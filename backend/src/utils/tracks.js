// Canonical exam track definitions shared by seed, workspace creation, and v2 migration
const EXAM_TRACKS = [
  {
    id: 'jee_main_adv',
    name: 'JEE Main & Advanced',
    shortName: 'JEE PCM',
    description: 'Physics, Chemistry & Mathematics with +4 / -1 marking.',
    markCorrect: 4,
    markIncorrect: -1,
    defaultDailyHours: 6,
    subjects: [
      { slug: 'physics', name: 'Physics', color: '#1f4db8', dailyMinutes: 120, dailyQuestions: 25 },
      { slug: 'chem', name: 'Chemistry', color: '#0f766e', dailyMinutes: 120, dailyQuestions: 30 },
      { slug: 'maths', name: 'Mathematics', color: '#b45309', dailyMinutes: 120, dailyQuestions: 25 }
    ],
    milestones: [
      { name: 'JEE Main Session 1', dateOffsetDays: 24 },
      { name: 'JEE Main Session 2', dateOffsetDays: 92 },
      { name: 'JEE Advanced', dateOffsetDays: 145 }
    ],
    habits: [
      { name: 'Formula Revision', unit: 'min', target: 20 },
      { name: 'Error Notebook Review', unit: 'items', target: 5 }
    ]
  },
  {
    id: 'jee_barch',
    name: 'JEE Paper 2A & NATA',
    shortName: 'B.Arch / NATA',
    description: 'Mathematics, Drawing, Aptitude, GK, English + optional Board phase.',
    markCorrect: 4,
    markIncorrect: -1,
    defaultDailyHours: 6,
    subjects: [
      { slug: 'drawing', name: 'Drawing & Sketching', color: '#b45309', dailyMinutes: 90, dailyQuestions: 2 },
      { slug: 'maths', name: 'Mathematics', color: '#1f4db8', dailyMinutes: 90, dailyQuestions: 25 },
      { slug: 'lr', name: 'Logical Reasoning', color: '#0f766e', dailyMinutes: 45, dailyQuestions: 20 },
      { slug: 'gk', name: 'Architectural GK', color: '#475569', dailyMinutes: 30, dailyQuestions: 15 },
      { slug: 'english', name: 'English', color: '#6b7280', dailyMinutes: 30, dailyQuestions: 10 },
      { slug: 'physics', name: 'Physics (Boards)', color: '#334155', dailyMinutes: 60, dailyQuestions: 15, archived: true },
      { slug: 'chem', name: 'Chemistry (Boards)', color: '#0e7490', dailyMinutes: 60, dailyQuestions: 15, archived: true }
    ],
    milestones: [
      { name: 'JEE Main Paper 2A', dateOffsetDays: 22 },
      { name: 'Class 12 Boards', dateOffsetDays: 58 },
      { name: 'NATA Attempt 1', dateOffsetDays: 93 }
    ],
    habits: [
      { name: 'Freehand Line Practice', unit: 'min', target: 20 },
      { name: 'French Practice', unit: 'lessons', target: 2 }
    ]
  },
  {
    id: 'neet',
    name: 'NEET UG',
    shortName: 'NEET PCB',
    description: 'Physics, Chemistry & Biology (Botany + Zoology) with +4 / -1 marking.',
    markCorrect: 4,
    markIncorrect: -1,
    defaultDailyHours: 7,
    subjects: [
      { slug: 'botany', name: 'Botany', color: '#157a44', dailyMinutes: 100, dailyQuestions: 35 },
      { slug: 'zoology', name: 'Zoology', color: '#0f766e', dailyMinutes: 100, dailyQuestions: 35 },
      { slug: 'physics', name: 'Physics', color: '#1f4db8', dailyMinutes: 100, dailyQuestions: 25 },
      { slug: 'chem', name: 'Chemistry', color: '#b45309', dailyMinutes: 100, dailyQuestions: 30 }
    ],
    milestones: [
      { name: 'Full Syllabus Mock Series', dateOffsetDays: 45 },
      { name: 'NEET UG Examination', dateOffsetDays: 126 }
    ],
    habits: [
      { name: 'NCERT Active Recall', unit: 'pages', target: 12 },
      { name: 'Error Notebook Review', unit: 'items', target: 5 }
    ]
  },
  {
    id: 'boards',
    name: 'Class 12 Boards',
    shortName: 'Boards',
    description: 'CBSE, GSEB, ICSE or State Boards with customizable subjects.',
    markCorrect: 1,
    markIncorrect: 0,
    defaultDailyHours: 5,
    subjects: [
      { slug: 'physics', name: 'Physics', color: '#1f4db8', dailyMinutes: 75, dailyQuestions: 10 },
      { slug: 'chem', name: 'Chemistry', color: '#0f766e', dailyMinutes: 75, dailyQuestions: 10 },
      { slug: 'maths', name: 'Mathematics', color: '#b45309', dailyMinutes: 90, dailyQuestions: 15 },
      { slug: 'english', name: 'English', color: '#475569', dailyMinutes: 45, dailyQuestions: 5 }
    ],
    milestones: [
      { name: 'Pre-Board Exams', dateOffsetDays: 20 },
      { name: 'Board Finals', dateOffsetDays: 58 }
    ],
    habits: [
      { name: 'Previous Year Papers', unit: 'questions', target: 5 },
      { name: 'Derivations & Diagrams', unit: 'items', target: 2 }
    ]
  },
  {
    id: 'upsc',
    name: 'UPSC CSE',
    shortName: 'UPSC',
    description: 'GS Papers, CSAT, Optional, Current Affairs & Answer Writing.',
    markCorrect: 2,
    markIncorrect: -0.66,
    defaultDailyHours: 8,
    subjects: [
      { slug: 'gs', name: 'General Studies', color: '#1f4db8', dailyMinutes: 150, dailyQuestions: 20 },
      { slug: 'ca', name: 'Current Affairs', color: '#0f766e', dailyMinutes: 75, dailyQuestions: 10 },
      { slug: 'optional', name: 'Optional Subject', color: '#b45309', dailyMinutes: 120, dailyQuestions: 10 },
      { slug: 'csat', name: 'CSAT', color: '#475569', dailyMinutes: 45, dailyQuestions: 15 },
      { slug: 'essay', name: 'Answer Writing', color: '#b42318', dailyMinutes: 60, dailyQuestions: 3 }
    ],
    milestones: [
      { name: 'UPSC Prelims', dateOffsetDays: 148 },
      { name: 'UPSC Mains', dateOffsetDays: 260 }
    ],
    habits: [
      { name: 'Editorial Reading', unit: 'articles', target: 3 },
      { name: 'Flashcards / Revision', unit: 'cards', target: 25 }
    ]
  },
  {
    id: 'gate',
    name: 'GATE',
    shortName: 'GATE',
    description: 'Core engineering subjects, Engineering Maths & Aptitude.',
    markCorrect: 2,
    markIncorrect: -0.66,
    defaultDailyHours: 5,
    subjects: [
      { slug: 'core1', name: 'Core Subjects', color: '#1f4db8', dailyMinutes: 150, dailyQuestions: 25 },
      { slug: 'engmath', name: 'Engineering Maths', color: '#0f766e', dailyMinutes: 60, dailyQuestions: 15 },
      { slug: 'apt', name: 'General Aptitude', color: '#b45309', dailyMinutes: 45, dailyQuestions: 15 }
    ],
    milestones: [{ name: 'GATE Examination', dateOffsetDays: 39 }],
    habits: [
      { name: 'GATE PYQs', unit: 'questions', target: 10 },
      { name: 'Short Notes Revision', unit: 'min', target: 20 }
    ]
  },
  {
    id: 'cat',
    name: 'CAT / MBA',
    shortName: 'CAT',
    description: 'VARC, DILR & Quantitative Aptitude with +3 / -1 marking.',
    markCorrect: 3,
    markIncorrect: -1,
    defaultDailyHours: 4,
    subjects: [
      { slug: 'varc', name: 'VARC', color: '#1f4db8', dailyMinutes: 75, dailyQuestions: 12 },
      { slug: 'dilr', name: 'DILR', color: '#0f766e', dailyMinutes: 75, dailyQuestions: 8 },
      { slug: 'qa', name: 'Quantitative Aptitude', color: '#b45309', dailyMinutes: 90, dailyQuestions: 20 }
    ],
    milestones: [
      { name: 'SimCAT / Mock Block', dateOffsetDays: 60 },
      { name: 'CAT Exam Day', dateOffsetDays: 330 }
    ],
    habits: [
      { name: 'Daily RC / Aeon Read', unit: 'passages', target: 3 },
      { name: 'Mental Math Drill', unit: 'min', target: 15 }
    ]
  },
  {
    id: 'custom',
    name: 'Custom Exam / Study Goal',
    shortName: 'Custom',
    description: 'Start clean and add your own subjects, targets, and exam dates.',
    markCorrect: 1,
    markIncorrect: 0,
    defaultDailyHours: 4,
    subjects: [
      { slug: 'subj1', name: 'Core Subject', color: '#1f4db8', dailyMinutes: 90, dailyQuestions: 15 },
      { slug: 'subj2', name: 'Practice & Revision', color: '#0f766e', dailyMinutes: 60, dailyQuestions: 10 }
    ],
    milestones: [{ name: 'Primary Exam Date', dateOffsetDays: 60 }],
    habits: [{ name: 'Daily Recap', unit: 'min', target: 15 }]
  }
];

function getTrack(id) {
  return EXAM_TRACKS.find(t => t.id === id) || EXAM_TRACKS[EXAM_TRACKS.length - 1];
}

module.exports = { EXAM_TRACKS, getTrack };
