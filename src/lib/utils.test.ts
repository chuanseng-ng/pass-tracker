// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadFile } from './download';
import { joinList } from './format';
import { defaultStorage } from './storage';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('joinList', () => {
  it('joins names with commas and the chosen conjunction', () => {
    expect(joinList([])).toBe('');
    expect(joinList(['Ana'])).toBe('Ana');
    expect(joinList(['Ana', 'Ben'])).toBe('Ana and Ben');
    expect(joinList(['Ana', 'Ben', 'Cho'])).toBe('Ana, Ben and Cho');
    expect(joinList(['BM', 'Climba'], 'or')).toBe('BM or Climba');
    expect(joinList(['A', 'B', 'C'], 'or')).toBe('A, B or C');
  });
});

describe('defaultStorage', () => {
  it('returns window.localStorage when accessible', () => {
    expect(defaultStorage()).toBe(window.localStorage);
  });

  it('returns undefined when localStorage access throws', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    try {
      expect(defaultStorage()).toBeUndefined();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
    }
  });
});

describe('downloadFile', () => {
  it('creates an object URL, triggers a download link, cleans up the DOM, and revokes the URL', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    let clickedDownload = '';
    let clickedHref = '';
    click.mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownload = this.download;
      clickedHref = this.href;
      expect(document.body.contains(this)).toBe(true);
    });

    downloadFile('hello', 'test.txt', 'text/plain');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('text/plain');
    expect(clickedDownload).toBe('test.txt');
    expect(clickedHref).toBe('blob:mock-url');
    expect(document.querySelector('a[download="test.txt"]')).toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});
