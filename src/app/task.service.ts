import { Injectable, signal, effect, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Firestore, collection, collectionData, addDoc, updateDoc, deleteDoc, doc, query, orderBy } from '@angular/fire/firestore';
import { Observable, Subscription } from 'rxjs';

export interface TaskEntry {
  id: string;
  date: string;
  julianDate: string;
  taskNumber: string;
  description: string;
  hours: string;
  status: string;
  type: 'Regular' | 'Special';
}

@Injectable({ providedIn: 'root' })
export class TaskService {
  private platformId = inject(PLATFORM_ID);
  private firestore: Firestore = inject(Firestore);

  tasks = signal<TaskEntry[]>([]);
  private tasksCollection = collection(this.firestore, 'tasks');
  private tasksSubscription?: Subscription;

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.loadTasks();
    }
  }

  private loadTasks() {
    // Query tasks ordered by date or any other field you prefer
    // Since Julian Date depends on Date, orderBy date is fine.
    const tasksQuery = query(this.tasksCollection);

    // collectionData provides an Observable of the documents
    const tasks$ = collectionData(tasksQuery, { idField: 'id' }) as Observable<TaskEntry[]>;

    this.tasksSubscription = tasks$.subscribe(tasksData => {
      // Re-apply redistribute hours logic whenever data comes from Firestore
      this.tasks.set(this.redistributeHours(tasksData));
    });
  }

  ngOnDestroy() {
    if (this.tasksSubscription) {
      this.tasksSubscription.unsubscribe();
    }
  }

  private redistributeHours(tasks: TaskEntry[]): TaskEntry[] {
    const TOTAL_MINUTES = 450; // 7.5 hours * 60 minutes

    // Group tasks by date
    const groups = new Map<string, TaskEntry[]>();
    tasks.forEach(t => {
      const group = groups.get(t.date) || [];
      group.push(t);
      groups.set(t.date, group);
    });

    // Update hours for each group
    return tasks.map(task => {
      const dayTasks = groups.get(task.date) || [];
      const count = dayTasks.length;

      if (count <= 1) {
        return { ...task, hours: '07:30' };
      }

      const minutesPerTask = Math.floor(TOTAL_MINUTES / count);
      const hours = Math.floor(minutesPerTask / 60);
      const mins = minutesPerTask % 60;

      // Format as HH:MM
      const formattedHours = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
      return { ...task, hours: formattedHours };
    });
  }

  async addTask(task: Omit<TaskEntry, 'id' | 'julianDate'>) {
    const dateObj = new Date(task.date);
    const julianDate = this.getJulianDate(dateObj);

    const newTask = {
      ...task,
      julianDate
    };

    try {
      await addDoc(this.tasksCollection, newTask);
    } catch (e) {
      console.error("Error adding document: ", e);
    }
  }

  async deleteTask(id: string) {
    const taskDocRef = doc(this.firestore, `tasks/${id}`);
    try {
      await deleteDoc(taskDocRef);
    } catch (e) {
      console.error("Error deleting document: ", e);
    }
  }

  async updateTask(id: string, task: Omit<TaskEntry, 'id' | 'julianDate'>) {
    const dateObj = new Date(task.date);
    const julianDate = this.getJulianDate(dateObj);
    const taskDocRef = doc(this.firestore, `tasks/${id}`);

    try {
      await updateDoc(taskDocRef, { ...task, julianDate });
    } catch (e) {
      console.error("Error updating document: ", e);
    }
  }

  async clearAll() {
    if (isPlatformBrowser(this.platformId) && confirm('هل أنت متأكد من مسح جميع المهام؟')) {
      const tasksSnapshot = this.tasks();
      for (const task of tasksSnapshot) {
        try {
          await deleteDoc(doc(this.firestore, `tasks/${task.id}`));
        } catch (e) {
          console.error("Error clearing document: ", e);
        }
      }
    }
  }

  getJulianDate(date: Date): string {
    const utcDate = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const utcStart = Date.UTC(date.getFullYear(), 0, 0);
    const oneDay = 1000 * 60 * 60 * 24;
    const day = Math.floor((utcDate - utcStart) / oneDay);
    return day.toString().padStart(3, '0');
  }
}
