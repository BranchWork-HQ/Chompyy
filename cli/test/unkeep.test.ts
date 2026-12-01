// Undo after Keep: a real repo with a real remote (keptrepo.ts); only `gh` is faked.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { homePath } from '../src/home.js';
import { outbox, sendKept } from '../src/send.js';
import { planUnkeep, unkeep } from '../src/unkeep.js';
import { NOW, useTempHome } from './helpers.js';
import { card, fakeGh, g, keep, mergeOnGithub, setup } from './keptrepo.js';

useTempHome();

const has = (work: string, file: string) => existsSync(join(work, file));
const send = (work: string, fake: ReturnType<typeof fakeGh>, ...ids: string[]) => sendKept(ids.map((id) => card(id, work)), { gh: fake.gh, now: () => NOW });

describe('Undo after Keep', () => {
  it('takes the newest kept card off main by moving main back one step', () => {
    const { work } = setup();
    const start = g(work, 'rev-parse', 'main');
    keep(work, '31', 'b.txt', 'badge\n');
    expect(planUnkeep(card('31', work)).line).toBe('Takes card 31 off your main: it moves back one step, to before the Keep.');
    const r = unkeep(card('31', work), { gh: fakeGh().gh });
    expect(r.message).toBe('Undone #31 after Keep: your main moved back one step, to before its Keep.');
    expect(r.unkept).toEqual({ how: 'dropped' });
    expect(g(work, 'rev-parse', 'main')).toBe(start);
    expect(has(work, 'b.txt')).toBe(false);
    expect(outbox(work, 'main')!.cards).toEqual([]);
  });

  it('reverses a card with one Undo commit when commits came after it, and Send leaves it out', () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    writeFileSync(join(work, 'mine.txt'), 'mine\n');
    g(work, 'add', '-A');
    g(work, 'commit', '-q', '-m', 'my own fix');
    expect(planUnkeep(card('31', work)).line).toBe('Takes card 31 off your main with one Undo commit (the 2 commits after it stay).');
    const r = unkeep(card('31', work), { gh: fakeGh().gh });
    expect(r.unkept).toEqual({ how: 'reverted' });
    expect(r.message).toBe('Undone #31 after Keep: one Undo commit on main reverses it, and the commits after it stay.');
    expect(g(work, 'log', '-1', '--format=%s')).toBe('Undo Chompyy card #31: Card 31');
    expect([has(work, 'b.txt'), has(work, 'c.txt'), has(work, 'mine.txt')]).toEqual([false, true, true]);
    // The Undo isn't your own commit to push, and card 31 isn't sent.
    const o = outbox(work, 'main')!;
    expect(o.cards.map((c) => c.id)).toEqual(['36']);
    expect(o.own).toBe(1);
    expect(() => unkeep(card('31', work))).toThrow('Card #31 is already undone on main.');
  });

  it('counts a card kept again after its Undo', () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    unkeep(card('31', work), { gh: fakeGh().gh });
    keep(work, '31', 'b.txt', 'badge, take two\n');
    expect(outbox(work, 'main')!.cards.map((c) => c.id)).toEqual(['36', '31']);
  });

  it('changes nothing when a later card changed the same lines, and names the card to undo first', () => {
    const { work } = setup();
    keep(work, '31', 'a.txt', 'two\n');
    keep(work, '36', 'a.txt', 'three\n', 'main'); // built on card 31
    const before = g(work, 'rev-parse', 'main');
    expect(() => unkeep(card('31', work), { gh: fakeGh().gh })).toThrow(
      'Undo card 36 first: card 36 changed the same lines in a.txt after card 31. Nothing was changed.',
    );
    expect(g(work, 'rev-parse', 'main')).toBe(before);
    expect(g(work, 'status', '--porcelain')).toBe('');
  });

  it('says when a later card was built on the undone one, so its PR would bring the work back', () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n', 'main'); // started from your main, with card 31 in it
    const note = 'Undo card 36 too, or its PR brings this work back: it was built on card 31.';
    expect(planUnkeep(card('31', work)).line.split('\n')[1]).toBe(note);
    expect(unkeep(card('31', work), { gh: fakeGh().gh }).message.split('\n')[1]).toBe(note);
  });

  it("keeps your unsaved changes, and stops when they touch the card's files", () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    writeFileSync(join(work, 'a.txt'), 'my edit\n');
    unkeep(card('31', work), { gh: fakeGh().gh });
    expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('my edit\n');
    expect(has(work, 'b.txt')).toBe(false);

    writeFileSync(join(work, 'c.txt'), 'my own checklist\n');
    const before = g(work, 'rev-parse', 'main');
    expect(() => unkeep(card('36', work), { gh: fakeGh().gh })).toThrow(/^Commit or set aside your unsaved changes in .* first: they touch files card 36 changed/);
    expect(g(work, 'rev-parse', 'main')).toBe(before);
    expect(readFileSync(join(work, 'c.txt'), 'utf8')).toBe('my own checklist\n');
  });

  it("closes the card's open PR and forgets it, so Send never brings it back", () => {
    const { work } = setup();
    const fake = fakeGh();
    keep(work, '31', 'b.txt', 'badge\n');
    send(work, fake, '31');
    expect(planUnkeep(card('31', work)).line).toBe('Closes PR #87, then takes card 31 off your main: it moves back one step, to before the Keep.');
    const r = unkeep(card('31', work), { gh: fake.gh });
    expect(r.message).toBe('Undone #31 after Keep: your main moved back one step, to before its Keep. Closed PR #87.');
    expect(r.unkept).toEqual({ how: 'dropped', closed: 87 });
    expect(fake.calls.at(-1)!.args).toEqual(['pr', 'close', '87', '--repo', 'acme/app', '--delete-branch', '--comment', 'Undone in Chompyy: card 31 was taken off main before this merged.']);
    expect(readFileSync(homePath('sent.json'), 'utf8')).not.toContain('"31"');
    expect(send(work, fake, '31').message).toBe("Nothing to send: GitHub's main has every kept card already.");
    expect(fake.created()).toHaveLength(1);
  });

  it("opens a revert PR once the card's PR merged on GitHub, even after your main caught up", () => {
    const { d, bare, work } = setup();
    const fake = fakeGh();
    keep(work, '31', 'b.txt', 'badge\n');
    send(work, fake, '31');
    mergeOnGithub(d, bare, fake, '31');
    expect(send(work, fake, '31').message).toBe("Nothing to send: GitHub's main has every kept card already: your main now matches GitHub's.");
    const caughtUp = g(work, 'rev-parse', 'main');
    expect(planUnkeep(card('31', work)).line).toBe('Opens a PR on GitHub that reverts PR #87, which landed card 31 on main. Your main follows once you merge it and pull.');
    const r = unkeep(card('31', work), { gh: fake.gh });
    expect(fake.calls.at(-1)!.args).toEqual(['pr', 'revert', '87', '--repo', 'acme/app', '--title', 'Undo kept card 31: Card 31', '--body-file', '-']);
    expect(r.message).toBe('Merge PR #88 on GitHub to undo card 31: it reverts PR #87. Your main follows when you pull.\nhttps://github.com/acme/app/pull/88');
    expect(r.unkept).toEqual({ how: 'revert-pr', pr: { number: 88, url: 'https://github.com/acme/app/pull/88' } });
    expect(g(work, 'rev-parse', 'main')).toBe(caughtUp);
  });

  it("lets Send catch your main up to GitHub's after an undo", () => {
    const { d, bare, work } = setup();
    const fake = fakeGh();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    send(work, fake, '31', '36');
    mergeOnGithub(d, bare, fake, '36');
    expect(unkeep(card('31', work), { gh: fake.gh }).unkept).toEqual({ how: 'reverted', closed: 87 });
    // Left: card 36 (on GitHub now) and card 31 with its Undo, which add up to nothing.
    expect(send(work, fake, '36').message).toBe("Nothing to send: GitHub's main has every kept card already: your main now matches GitHub's.");
    expect(g(work, 'rev-parse', 'main')).toBe(g(work, 'rev-parse', 'origin/main'));
  });
});
