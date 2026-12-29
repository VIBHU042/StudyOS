// Original transparent SVG sticker packs for StudyOS v4 chat (no copyrighted art, no plain emoji substitutes)
function makeSvgSticker(bg, accent, label, sub, shape = 'badge') {
  const safeLabel = label.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const safeSub = sub.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const emblem = shape === 'burst'
    ? `<polygon points="60,8 73,32 100,26 88,50 112,64 86,74 92,102 68,88 52,110 44,84 18,90 30,66 8,50 34,40 28,14 50,28" fill="${bg}" stroke="${accent}" stroke-width="3"/>`
    : shape === 'pill'
      ? `<rect x="8" y="24" width="104" height="72" rx="34" fill="${bg}" stroke="${accent}" stroke-width="3.5"/>`
      : `<rect x="10" y="14" width="100" height="92" rx="22" fill="${bg}" stroke="${accent}" stroke-width="3.5"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="104" height="104" role="img" aria-label="${safeLabel}">${emblem}<text x="60" y="54" text-anchor="middle" dominant-baseline="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="800" fill="${accent}">${safeLabel}</text><text x="60" y="75" text-anchor="middle" dominant-baseline="middle" font-family="system-ui,sans-serif" font-size="10" font-weight="600" fill="#e5e7eb">${safeSub}</text></svg>`;
}

const STICKER_PACKS = [
  {
    slug: 'focus-mode',
    name: 'Focus Mode',
    description: 'Deep-work cues for silent study rooms.',
    isAnimated: true,
    stickers: [
      { slug: 'locked-in', label: 'LOCKED IN', sub: 'Do not disturb', tags: ['focus', 'deep'], svg: makeSvgSticker('#111827', '#60a5fa', 'LOCKED IN', 'Deep Work', 'badge'), isAnimated: true },
      { slug: 'deep-block', label: '3H GRIND', sub: 'No phone zone', tags: ['timer', '3h'], svg: makeSvgSticker('#0f172a', '#38bdf8', '3H GRIND', 'No Phone', 'pill'), isAnimated: false },
      { slug: 'flow-state', label: 'FLOW ON', sub: 'In the zone', tags: ['flow', 'focus'], svg: makeSvgSticker('#102a24', '#34d399', 'FLOW ON', 'In The Zone', 'badge'), isAnimated: true },
      { slug: 'back-soon', label: 'BRB', sub: 'Quick refill', tags: ['break', 'water'], svg: makeSvgSticker('#1e293b', '#94a3b8', 'BRB 5m', 'Quick Refill', 'pill'), isAnimated: false }
    ]
  },
  {
    slug: 'study-reactions',
    name: 'Study Reactions',
    description: 'Quick reactions for problem-solving wins.',
    isAnimated: false,
    stickers: [
      { slug: 'got-it', label: 'SOLVED!', sub: 'Clean answer', tags: ['win', 'math'], svg: makeSvgSticker('#0b2919', '#4ade80', 'SOLVED!', 'Clean Hit', 'burst') },
      { slug: 'silly-error', label: 'OOPS', sub: 'Sign flip!', tags: ['mistake', 'silly'], svg: makeSvgSticker('#2d1215', '#f87171', 'SIGN FLIP', 'Again?!', 'badge') },
      { slug: 'wait-what', label: 'WAIT...', sub: 'Re-reading', tags: ['confused', 'read'], svg: makeSvgSticker('#261d0b', '#fbbf24', 'WAIT...', 'Re-reading', 'pill') },
      { slug: 'noted', label: 'NOTED', sub: 'In Error Book', tags: ['notes', 'ok'], svg: makeSvgSticker('#172136', '#818cf8', 'NOTED', 'Logged It', 'badge') }
    ]
  },
  {
    slug: 'exam-prep',
    name: 'Exam Prep',
    description: 'Mock test and revision day stickers.',
    isAnimated: false,
    stickers: [
      { slug: 'mock-day', label: 'MOCK TIME', sub: 'Full paper', tags: ['test', 'mock'], svg: makeSvgSticker('#1e1b4b', '#a5b4fc', 'MOCK TIME', 'Full Paper', 'badge') },
      { slug: 'revise-now', label: 'REVISE', sub: 'Active recall', tags: ['revision', 'ncert'], svg: makeSvgSticker('#083344', '#22d3ee', 'REVISE', 'Active Recall', 'pill') },
      { slug: 'pyq-time', label: 'PYQ RUN', sub: 'Past papers', tags: ['pyq', 'practice'], svg: makeSvgSticker('#1c1917', '#fb923c', 'PYQ RUN', 'Past Papers', 'badge') },
      { slug: 'formula-hit', label: 'FORMULA', sub: 'Sheet check', tags: ['formula', 'maths'], svg: makeSvgSticker('#172554', '#60a5fa', 'FORMULAS', 'Locked', 'pill') }
    ]
  },
  {
    slug: 'brain-overload',
    name: 'Brain Overload',
    description: 'When integration by parts fights back.',
    isAnimated: true,
    stickers: [
      { slug: 'brain-full', label: 'RAM FULL', sub: '99% used', tags: ['tired', 'brain'], svg: makeSvgSticker('#2b111a', '#fb7185', 'RAM FULL', '99% Used', 'burst'), isAnimated: true },
      { slug: 'need-chai', label: 'CHAI PLS', sub: 'Recharge', tags: ['tea', 'coffee', 'break'], svg: makeSvgSticker('#2b1d12', '#f59e0b', 'CHAI PLS', 'Recharge', 'pill') },
      { slug: 'plot-twist', label: 'TWIST!', sub: 'Hard question', tags: ['hard', 'funny'], svg: makeSvgSticker('#1e1b2e', '#c084fc', 'PLOT TWIST', 'Too Hard', 'burst') },
      { slug: 'sleep-soon', label: 'ZZZ', sub: 'Save & sleep', tags: ['sleep', 'night'], svg: makeSvgSticker('#0f172a', '#64748b', 'SAVE & ZZZ', 'Rest Time', 'badge') }
    ]
  },
  {
    slug: 'motivation-celebration',
    name: 'Celebration & Boost',
    description: 'Cheer friends on after big milestones.',
    isAnimated: true,
    stickers: [
      { slug: 'lets-go', label: 'LET’S GO', sub: 'You got this', tags: ['hype', 'motivate'], svg: makeSvgSticker('#0c271c', '#2dd4bf', 'LET’S GO!', 'You Got It', 'burst'), isAnimated: true },
      { slug: 'streak-up', label: 'STREAK+', sub: 'Consistent', tags: ['streak', 'fire'], svg: makeSvgSticker('#2a1508', '#fb923c', 'STREAK +1', 'Keep Going', 'badge'), isAnimated: true },
      { slug: 'respect', label: 'RESPECT', sub: 'Big milestone', tags: ['gg', 'praise'], svg: makeSvgSticker('#172554', '#facc15', 'BIG GG', 'Respect', 'burst') },
      { slug: 'breathe', label: 'BREAK', sub: 'Walk & water', tags: ['break', 'health'], svg: makeSvgSticker('#0a2920', '#4ade80', 'BREAK TIME', 'Hydrate', 'pill') }
    ]
  }
];

module.exports = { STICKER_PACKS };
