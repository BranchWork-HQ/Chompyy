import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addCard, attachImage, cardDir, formatCard, imageKind, type BoardData } from '../src/board.js';
import { NOW, useTempHome } from './helpers.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);

describe('a picture on a parked idea', () => {
  useTempHome();

  const file = (name: string, bytes: Buffer) => {
    const path = join(process.env.CHOMPYY_HOME!, name);
    writeFileSync(path, bytes);
    return path;
  };
  const card = () => addCard({ nextId: 1, cards: [] } as BoardData, 'Fix this layout', '/repo', NOW, 'later', 'feat/ui');

  it.each([
    ['shot.png', PNG, 'image.png'],
    ['photo.jpg', JPG, 'image.jpg'],
    ['Photo 2.JPEG', JPG, 'image.jpg'],
  ])('copies %s into the card folder and points the card at the copy', (name, bytes, stored) => {
    const c = card();
    const original = file(name, bytes);
    attachImage(c, original);
    expect(c.image).toBe(join(cardDir(c), stored));
    rmSync(original);
    expect(readFileSync(c.image!)).toEqual(bytes);
    expect(formatCard(c)).toContain(stored);
  });

  it.each([
    ['anim.gif', Buffer.from('GIF89a....')],
    ['notes.txt', Buffer.from('hello')],
    ['renamed.png', Buffer.from('GIF89a....')],
    ['empty.jpg', Buffer.alloc(0)],
    ['noextension', PNG],
  ])('refuses %s: not a png or jpg', (name, bytes) => {
    const c = card();
    expect(() => attachImage(c, file(name, bytes))).toThrow(/png or jpg/);
    expect(c.image).toBeUndefined();
    expect(existsSync(cardDir(c))).toBe(false);
  });

  it('refuses a missing file and a folder', () => {
    const folder = join(process.env.CHOMPYY_HOME!, 'folder.png');
    mkdirSync(folder);
    expect(() => imageKind(folder)).toThrow(/exists/);
    expect(() => imageKind(join(process.env.CHOMPYY_HOME!, 'gone.png'))).toThrow(/exists/);
  });
});
