import { reactive } from 'vue';

/** 极简全局提示，避免为了一个 toast 引入 UI 库 */
export const toast = reactive({ text: '', error: false });

let timer = null;

export function showToast(text, error = false) {
  toast.text = text;
  toast.error = error;
  clearTimeout(timer);
  timer = setTimeout(() => {
    toast.text = '';
  }, 2400);
}

export function showError(err) {
  showToast(err?.message || '操作失败', true);
}