import { describe, expect, it, vi } from 'vitest';
import {
  clickElement,
  findInPage,
  inspectTarget,
  selectOption,
  typeText,
} from '../../src/content/actions';
import { captureDomSnapshot } from '../../src/content/dom-snapshot';

describe('content actions', () => {
  it('clicks, types into inputs, selects options, inspects target, and finds text', () => {
    document.body.innerHTML = `
      <form id="demo-form">
        <label for="name">Full Name</label>
        <input id="name" type="text" value="" />
        <input id="pw" type="password" aria-label="Secret Code" value="" />
        <select id="plan" aria-label="Plan">
          <option value="free">Free Tier</option>
          <option value="pro">Pro Plan</option>
        </select>
        <button id="go" type="button">Submit Form</button>
      </form>
      <p>Welcome to Gemini in Chrome testing fixture.</p>
    `;

    const clickedSpy = vi.fn();
    document.getElementById('go')!.addEventListener('click', clickedSpy);

    const snap = captureDomSnapshot();
    const nameRef = snap.elements.find((e) => e.label === 'Full Name')!.ref;
    const pwRef = snap.elements.find((e) => e.label === 'Secret Code')!.ref;
    const planRef = snap.elements.find((e) => e.label === 'Plan')!.ref;
    const btnRef = snap.elements.find((e) => e.label === 'Submit Form')!.ref;

    const pwInfo = inspectTarget({ ref: pwRef });
    expect(pwInfo.found).toBe(true);
    expect(pwInfo.inputType).toBe('password');

    typeText({ ref: nameRef, text: 'Alice' });
    expect((document.getElementById('name') as HTMLInputElement).value).toBe('Alice');

    selectOption({ ref: planRef, label: 'Pro Plan' });
    expect((document.getElementById('plan') as HTMLSelectElement).value).toBe('pro');

    clickElement({ ref: btnRef });
    expect(clickedSpy).toHaveBeenCalledTimes(1);

    const found = findInPage('Gemini in Chrome');
    expect(found.matchCount).toBe(1);
    expect((found.snippets as string[])[0]).toContain('Gemini in Chrome');
  });
});
