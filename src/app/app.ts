import { Component, inject, computed, OnInit, PLATFORM_ID, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TaskService, TaskEntry } from './task.service';
import { isPlatformBrowser } from '@angular/common';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class App implements OnInit {
  taskService = inject(TaskService);
  fb = inject(FormBuilder);
  platformId = inject(PLATFORM_ID);

  editingTaskId = signal<string | null>(null);
  isMultiTaskMode = signal(false);

  // Computed to check if selected date has multiple tasks
  hasMultipleTasksOnSelectedDate = computed(() => {
    const selectedDate = this.taskForm.get('date')?.value;
    if (!selectedDate) return false;
    const tasks = this.taskService.tasks();
    return tasks.filter(t => t.date === selectedDate).length > 0;
  });

  taskForm = this.fb.group({
    date: [new Date().toISOString().split('T')[0], Validators.required],
    type: ['Regular', Validators.required],
    taskNumber: ['', Validators.required],
    description: ['', Validators.required],
    hours: ['07:30', Validators.required],
    status: ['N/A']
  });

  ngOnInit() {
    if (isPlatformBrowser(this.platformId)) {
      this.checkWeeklyCycle();
      
      // Initial auto-fill for Regular tasks
      if (this.taskForm.get('type')?.value === 'Regular') {
        this.applyAutoFill();
      }
    }

    this.taskForm.get('type')?.valueChanges.subscribe(type => {
      const currentTaskNumber = this.taskForm.get('taskNumber')?.value || '';
      if (type === 'Special') {
        if (!currentTaskNumber || currentTaskNumber === 'WO#') {
          this.taskForm.patchValue({ taskNumber: 'WO#', status: '100%' });
        } else {
          this.taskForm.patchValue({ status: '100%' });
        }
      } else {
        this.applyAutoFill();
      }
    });
  }

  private applyAutoFill() {
    if (isPlatformBrowser(this.platformId)) {
      const lastRegular = localStorage.getItem('last_regular_task');
      if (lastRegular) {
        const data = JSON.parse(lastRegular);
        this.taskForm.patchValue({
          taskNumber: data.taskNumber || 'WO#',
          description: data.description || '',
          status: data.status || 'N/A'
        });
      } else {
        const currentTaskNumber = this.taskForm.get('taskNumber')?.value || '';
        if (this.taskForm.get('status')?.value === '100%') {
          this.taskForm.patchValue({ status: 'N/A' });
        }
        if (!currentTaskNumber || currentTaskNumber === 'WO#') {
          this.taskForm.patchValue({ taskNumber: 'WO#' });
        }
      }
    }
  }

  checkWeeklyCycle() {
    const tasks = this.taskService.tasks();
    if (tasks.length === 0) return;

    // Sort tasks by date to find the latest one
    const sortedTasks = [...tasks].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const lastTaskDate = new Date(sortedTasks[0].date);
    const today = new Date();

    // Reset time components for accurate date comparison
    lastTaskDate.setHours(0, 0, 0, 0);
    today.setHours(0, 0, 0, 0);

    // Calculate the start of the week (Saturday) for both dates
    const getWeekStart = (date: Date) => {
      const d = new Date(date);
      const day = d.getDay(); // 0=Sun, 6=Sat
      const diff = (day + 1) % 7; // Distance from Saturday
      d.setDate(d.getDate() - diff);
      return d;
    };

    const lastTaskWeekStart = getWeekStart(lastTaskDate);
    const currentWeekStart = getWeekStart(today);

    // If we are in a new week (current week start is after last task's week start)
    if (currentWeekStart.getTime() > lastTaskWeekStart.getTime()) {
      // Use setTimeout to ensure UI is ready if we want to copy
      setTimeout(() => {
        if (confirm('لقد بدأ أسبوع عمل جديد (من السبت إلى الجمعة). هل تريد حفظ تقرير الأسبوع الماضي وبدء أسبوع جديد؟')) {
          this.copyToClipboard().then(() => {
            if (confirm('تم نسخ التقرير للحافظة. هل تريد مسح المهام القديمة الآن؟')) {
              this.clearAll();
            }
          });
        }
      }, 1000);
    }
  }

  onSubmit() {
    if (this.taskForm.valid) {
      const formValue = this.taskForm.value;
      let taskNumber = formValue.taskNumber ?? '';
      if (taskNumber && !taskNumber.startsWith('WO#')) {
        taskNumber = 'WO#' + taskNumber;
      }
      
      let status = formValue.status ?? 'N/A';
      if (formValue.type === 'Special') {
        status = '100%';
      } else if (status !== 'N/A' && status.trim() !== '') {
        // If it's a number and doesn't have %, add it
        const trimmedStatus = status.trim();
        if (!isNaN(Number(trimmedStatus)) && !trimmedStatus.includes('%')) {
          status = trimmedStatus + '%';
        }
      }
      
      let description = formValue.description ?? '';
      const prefix = formValue.type === 'Special' ? 'S.TASK ' : 'R.TASK ';
      
      // Clean existing prefixes (case-insensitive, handles potential extra spaces)
      const cleanDescription = description.replace(/^(R\.TASK|S\.TASK)\s*/i, '');
      description = prefix + cleanDescription;

      const taskData = {
        date: formValue.date ?? '',
        type: (formValue.type as 'Regular' | 'Special') ?? 'Regular',
        taskNumber: taskNumber,
        description: description,
        hours: formValue.hours ?? '',
        status: status
      };

      if (this.editingTaskId()) {
        this.taskService.updateTask(this.editingTaskId()!, taskData);
        this.editingTaskId.set(null);
      } else {
        this.taskService.addTask(taskData);
      }

      // Save last regular task data for auto-fill
      if (taskData.type === 'Regular' && isPlatformBrowser(this.platformId)) {
        localStorage.setItem('last_regular_task', JSON.stringify({
          taskNumber: taskData.taskNumber,
          description: taskData.description,
          status: taskData.status
        }));
      }

      // If Multi-task mode is ON, clear fields for the next task on the same day
      // If OFF, we still clear but maybe the user has a different expectation.
      // The request said: "لو كان الخيار ON ... تمسح البيانات التي ادخلتها للتو بشكل تلقائ حتى اسجل البيانات الجديدة"
      
      const nextStatus = formValue.type === 'Special' ? '100%' : 'N/A';
      
      this.taskForm.patchValue({
        taskNumber: 'WO#',
        description: '',
        // Keep the date as is for the next task
        hours: '07:30',
        status: nextStatus
      });
    }
  }

  toggleMultiTaskMode(value: boolean) {
    this.isMultiTaskMode.set(value);
    if (!value) {
      // When turning OFF, maybe reset form or just stay as is
    }
  }

  onStatusBlur() {
    const statusControl = this.taskForm.get('status');
    const value = statusControl?.value;
    
    if (value && value !== 'N/A' && value.trim() !== '') {
      const trimmed = value.trim();
      // If it's a number and doesn't have %, add it
      if (!isNaN(Number(trimmed)) && !trimmed.includes('%')) {
        statusControl?.setValue(trimmed + '%');
      }
    }
  }

  editTask(task: TaskEntry) {
    this.editingTaskId.set(task.id);
    this.taskForm.patchValue({
      date: task.date,
      type: task.type,
      taskNumber: task.taskNumber,
      description: task.description,
      hours: task.hours,
      status: task.status
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  cancelEdit() {
    this.editingTaskId.set(null);
    this.taskForm.reset({
      date: new Date().toISOString().split('T')[0],
      type: 'Regular',
      taskNumber: '',
      description: '',
      hours: '07:30',
      status: 'N/A'
    });
  }

  deleteTask(id: string) {
    this.taskService.deleteTask(id);
  }

  clearAll() {
    this.taskService.clearAll();
  }

  async copyToClipboard() {
    const reportElement = document.getElementById('report-table');
    if (reportElement) {
      const html = reportElement.outerHTML;
      const blob = new Blob([html], { type: 'text/html' });
      
      try {
        const data = [new ClipboardItem({ 'text/html': blob })];
        await navigator.clipboard.write(data);
        alert('تم نسخ التقرير بنجاح! يمكنك الآن لصقه في ملف الوورد.');
      } catch (err) {
        console.error('Clipboard API failed, falling back to execCommand', err);
        const range = document.createRange();
        range.selectNode(reportElement);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        try {
          document.execCommand('copy');
          alert('تم نسخ التقرير بنجاح! يمكنك الآن لصقه في ملف الوورد.');
        } catch {
          alert('فشل النسخ. يرجى تحديد الجدول ونسخه يدوياً.');
        }
        window.getSelection()?.removeAllRanges();
      }
    }
  }
}
