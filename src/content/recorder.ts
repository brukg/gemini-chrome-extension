import { createId } from '../shared/messaging';
import type { RecordedStep } from '../shared/types';
import { computeAccessibleLabel, OVERLAY_ROOT_ID } from './dom-snapshot';
import { setRecordingOverlay } from './overlay';

let recording = false;
let recordedSteps: RecordedStep[] = [];
let onStopCallback: (() => void) | null = null;

function escapeCss(val: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(val);
  }
  return val.replace(/([^\w-])/g, '\\$1');
}

function buildSelector(el: Element): string {
  if (el.id) return `#${escapeCss(el.id)}`;
  const testId = el.getAttribute('data-testid');
  if (testId) return `[data-testid="${escapeCss(testId)}"]`;
  const name = el.getAttribute('name');
  if (name) return `${el.tagName.toLowerCase()}[name="${escapeCss(name)}"]`;
  const aria = el.getAttribute('aria-label');
  if (aria) return `${el.tagName.toLowerCase()}[aria-label="${escapeCss(aria)}"]`;
  return el.tagName.toLowerCase();
}

function pushStep(step: Omit<RecordedStep, 'id' | 'timestamp'>): void {
  recordedSteps.push({
    ...step,
    id: createId('step'),
    timestamp: Date.now(),
  });
  setRecordingOverlay(true, recordedSteps.length, () => {
    stopWorkflowRecording();
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'RECORDING_STOPPED_FROM_PAGE', steps: recordedSteps }).catch(() => {});
    }
  });
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage({ type: 'RECORDING_STEPS_UPDATED', steps: recordedSteps }).catch(() => {});
  }
}

function handleClick(event: MouseEvent): void {
  if (!recording) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest(`#${OVERLAY_ROOT_ID}`)) return;
  if (target instanceof HTMLInputElement && !['button', 'submit', 'checkbox', 'radio'].includes(target.type)) {
    return;
  }
  const label = computeAccessibleLabel(target, document) || target.tagName.toLowerCase();
  pushStep({
    type: 'click',
    description: `Click "${label}"`,
    selector: buildSelector(target),
    label,
  });
}

function handleChange(event: Event): void {
  if (!recording) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest(`#${OVERLAY_ROOT_ID}`)) return;

  const label = computeAccessibleLabel(target, document) || target.tagName.toLowerCase();
  if (target instanceof HTMLSelectElement) {
    const selectedText = target.options[target.selectedIndex]?.text || target.value;
    pushStep({
      type: 'select',
      description: `Select "${selectedText}" in "${label}"`,
      selector: buildSelector(target),
      label,
      value: selectedText,
    });
  } else if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    const isPassword = target instanceof HTMLInputElement && target.type === 'password';
    const val = isPassword ? '[REDACTED]' : target.value;
    pushStep({
      type: 'type',
      description: `Type ${isPassword ? '[REDACTED]' : JSON.stringify(val)} into "${label}"`,
      selector: buildSelector(target),
      label,
      value: val,
    });
  }
}

function handleKeyDown(event: KeyboardEvent): void {
  if (!recording) return;
  if (event.key === 'Enter') {
    const target = event.target;
    if (target instanceof Element && target.closest(`#${OVERLAY_ROOT_ID}`)) return;
    pushStep({
      type: 'press_key',
      description: 'Press Enter',
      key: 'Enter',
    });
  }
}

export function startWorkflowRecording(onStop?: () => void): void {
  if (recording) return;
  recording = true;
  recordedSteps = [];
  onStopCallback = onStop ?? null;

  document.addEventListener('click', handleClick, true);
  document.addEventListener('change', handleChange, true);
  document.addEventListener('keydown', handleKeyDown, true);

  setRecordingOverlay(true, 0, () => {
    const steps = stopWorkflowRecording();
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'RECORDING_STOPPED_FROM_PAGE', steps }).catch(() => {});
    }
  });
}

export function stopWorkflowRecording(): RecordedStep[] {
  if (!recording) return [...recordedSteps];
  recording = false;

  document.removeEventListener('click', handleClick, true);
  document.removeEventListener('change', handleChange, true);
  document.removeEventListener('keydown', handleKeyDown, true);

  setRecordingOverlay(false, recordedSteps.length);
  const copy = [...recordedSteps];
  onStopCallback?.();
  onStopCallback = null;
  return copy;
}

export function isRecordingWorkflow(): boolean {
  return recording;
}
