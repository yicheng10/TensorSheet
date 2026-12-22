import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';

export interface KernelEvent {
  type: 'status' | 'stdout' | 'progress';
  state?: 'idle' | 'busy' | 'restarting';
  taskId?: string | null;
  text?: string;
  current?: number;
  total?: number;
}

export async function engineCall<T = unknown>(
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  return invoke<T>('engine_call', { method, params });
}

export async function getStartupFile(): Promise<string | null> {
  try {
    return await invoke<string | null>('get_startup_file');
  } catch {
    return null;
  }
}

export async function setWindowTitle(title: string): Promise<void> {
  try {
    await invoke('set_window_title', { title });
  } catch {
    document.title = title;
  }
}

export async function listenKernelEvents(cb: (evt: KernelEvent) => void): Promise<UnlistenFn> {
  return listen<KernelEvent>('kernel-event', (event) => {
    cb(event.payload);
  });
}

export async function pickOpenFileDialog(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [
      { name: 'TensorSheet / Data', extensions: ['tsheet', 'tbook', 'json', 'csv', 'npy', 'npz'] },
      { name: 'TensorSheet Workbook', extensions: ['tsheet', 'tbook', 'json'] },
      { name: 'CSV Table', extensions: ['csv'] },
      { name: 'NumPy Array', extensions: ['npy', 'npz'] },
    ],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickSaveFileDialog(
  defaultName = 'workbook.tsheet',
  format: 'json' | 'csv' | 'npy' = 'json',
): Promise<string | null> {
  const filters =
    format === 'csv'
      ? [{ name: 'CSV File', extensions: ['csv'] }]
      : format === 'npy'
        ? [{ name: 'NumPy Array', extensions: ['npy'] }]
        : [{ name: 'TensorSheet Workbook', extensions: ['tsheet', 'tbook', 'json'] }];
  const selected = await save({
    defaultPath: defaultName,
    filters,
  });
  return typeof selected === 'string' ? selected : null;
}
