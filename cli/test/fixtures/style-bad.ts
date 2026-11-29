// Strings that break cli/STYLE.md on purpose. style.test.ts checks that its checker rejects every one,
// so a checker that quietly stops catching a rule fails the suite.
import type { Text } from '../style.test.js';

export const BAD: { text: Text; rule: 'lines' | 'items' | 'names' }[] = [
  {
    rule: 'lines',
    text: { source: 'bad: three-line notification', kind: 'notification', text: '/compact before 14:20\nIts cache expires then.\nDone with it? Do nothing.' },
  },
  {
    rule: 'lines',
    text: { source: 'bad: three-line hook message', kind: 'hook', text: '🍪 /compact first.\nThe cache expired.\nOr send again.' },
  },
  {
    rule: 'items',
    text: { source: 'bad: six-item list', kind: 'cli', text: ['Six new:', '  #1 One', '  #2 Two', '  #3 Three', '  #4 Four', '  #5 Five', '  #6 Six'].join('\n') },
  },
  {
    rule: 'items',
    text: { source: 'bad: six bullets', kind: 'cli', text: ['- a', '- b', '- c', '- d', '- e', '- f'].join('\n') },
  },
  {
    rule: 'names',
    text: { source: 'bad: rule ID', kind: 'cli', text: 'Start here: C1 says /compact before a long break.' },
  },
  {
    rule: 'names',
    text: { source: 'bad: lane', kind: 'notification', text: 'Approved: the settings lane applies it in 10 minutes.' },
  },
  {
    rule: 'names',
    text: { source: 'bad: rung', kind: 'hook', text: 'Next rung: /clear.' },
  },
];
