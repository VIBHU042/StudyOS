// Preset exam tracks so ANY aspirant can start in seconds
window.StudyTracks = (function () {
  const TRACKS = {
    jee_main_adv: {
      id: 'jee_main_adv',
      name: 'JEE Main & Advanced',
      short: 'JEE PCM',
      description: 'Physics, Chemistry & Mathematics with +4 / -1 marking.',
      marking: { correct: 4, incorrect: -1 },
      defaultDailyHours: 6,
      subjects: [
        { id: 'physics', name: 'Physics', color: '#1f4db8', dailyMinutes: 120, dailyQuestions: 25 },
        { id: 'chem', name: 'Chemistry', color: '#0f766e', dailyMinutes: 120, dailyQuestions: 30 },
        { id: 'maths', name: 'Mathematics', color: '#b45309', dailyMinutes: 120, dailyQuestions: 25 }
      ],
      milestones: [
        { id: 'jee-s1', name: 'JEE Main Session 1', dateOffsetDays: 24, completed: false },
        { id: 'jee-s2', name: 'JEE Main Session 2', dateOffsetDays: 92, completed: false },
        { id: 'jee-adv', name: 'JEE Advanced', dateOffsetDays: 145, completed: false }
      ],
      habits: [
        { id: 'formula', name: 'Formula Revision', unit: 'min', target: 20 },
        { id: 'errors', name: 'Error Notebook Review', unit: 'items', target: 5 }
      ]
    },
    jee_barch: {
      id: 'jee_barch',
      name: 'JEE Paper 2A & NATA',
      short: 'B.Arch / NATA',
      description: 'Mathematics, Drawing, Aptitude, GK, English + optional Board phase.',
      marking: { correct: 4, incorrect: -1 },
      defaultDailyHours: 6,
      subjects: [
        { id: 'drawing', name: 'Drawing & Sketching', color: '#b45309', dailyMinutes: 90, dailyQuestions: 2 },
        { id: 'maths', name: 'Mathematics', color: '#1f4db8', dailyMinutes: 90, dailyQuestions: 25 },
        { id: 'lr', name: 'Logical Reasoning', color: '#0f766e', dailyMinutes: 45, dailyQuestions: 20 },
        { id: 'gk', name: 'Architectural GK', color: '#475569', dailyMinutes: 30, dailyQuestions: 15 },
        { id: 'english', name: 'English', color: '#6b7280', dailyMinutes: 30, dailyQuestions: 10 },
        { id: 'physics', name: 'Physics (Boards)', color: '#334155', dailyMinutes: 60, dailyQuestions: 15, archived: true },
        { id: 'chem', name: 'Chemistry (Boards)', color: '#0e7490', dailyMinutes: 60, dailyQuestions: 15, archived: true }
      ],
      milestones: [
        { id: 'jee-p2', name: 'JEE Main Paper 2A', dateOffsetDays: 22, completed: false },
        { id: 'boards', name: 'Class 12 Boards', dateOffsetDays: 58, completed: false },
        { id: 'nata', name: 'NATA Attempt 1', dateOffsetDays: 93, completed: false }
      ],
      habits: [
        { id: 'sketch', name: 'Freehand Line Practice', unit: 'min', target: 20 },
        { id: 'french', name: 'French Practice', unit: 'lessons', target: 2 }
      ]
    },
    neet: {
      id: 'neet',
      name: 'NEET UG',
      short: 'NEET PCB',
      description: 'Physics, Chemistry & Biology (Botany + Zoology) with +4 / -1 marking.',
      marking: { correct: 4, incorrect: -1 },
      defaultDailyHours: 7,
      subjects: [
        { id: 'botany', name: 'Botany', color: '#157a44', dailyMinutes: 100, dailyQuestions: 35 },
        { id: 'zoology', name: 'Zoology', color: '#0f766e', dailyMinutes: 100, dailyQuestions: 35 },
        { id: 'physics', name: 'Physics', color: '#1f4db8', dailyMinutes: 100, dailyQuestions: 25 },
        { id: 'chem', name: 'Chemistry', color: '#b45309', dailyMinutes: 100, dailyQuestions: 30 }
      ],
      milestones: [
        { id: 'neet-mock', name: 'Full Syllabus Mock Series', dateOffsetDays: 45, completed: false },
        { id: 'neet-exam', name: 'NEET UG Examination', dateOffsetDays: 126, completed: false }
      ],
      habits: [
        { id: 'ncert', name: 'NCERT Active Recall', unit: 'pages', target: 12 },
        { id: 'errors', name: 'Error Notebook Review', unit: 'items', target: 5 }
      ]
    },
    boards: {
      id: 'boards',
      name: 'Class 12 Boards',
      short: 'Boards',
      description: 'CBSE, GSEB, ICSE or State Boards with customizable subjects.',
      marking: { correct: 1, incorrect: 0 },
      defaultDailyHours: 5,
      subjects: [
        { id: 'physics', name: 'Physics', color: '#1f4db8', dailyMinutes: 75, dailyQuestions: 10 },
        { id: 'chem', name: 'Chemistry', color: '#0f766e', dailyMinutes: 75, dailyQuestions: 10 },
        { id: 'maths', name: 'Mathematics', color: '#b45309', dailyMinutes: 90, dailyQuestions: 15 },
        { id: 'english', name: 'English', color: '#475569', dailyMinutes: 45, dailyQuestions: 5 }
      ],
      milestones: [
        { id: 'preboard', name: 'Pre-Board Exams', dateOffsetDays: 20, completed: false },
        { id: 'finals', name: 'Board Finals', dateOffsetDays: 58, completed: false }
      ],
      habits: [
        { id: 'pyq', name: 'Previous Year Papers', unit: 'questions', target: 5 },
        { id: 'diagrams', name: 'Derivations & Diagrams', unit: 'items', target: 2 }
      ]
    },
    upsc: {
      id: 'upsc',
      name: 'UPSC CSE',
      short: 'UPSC',
      description: 'GS Papers, CSAT, Optional, Current Affairs & Answer Writing.',
      marking: { correct: 2, incorrect: -0.66 },
      defaultDailyHours: 8,
      subjects: [
        { id: 'gs', name: 'General Studies', color: '#1f4db8', dailyMinutes: 150, dailyQuestions: 20 },
        { id: 'ca', name: 'Current Affairs', color: '#0f766e', dailyMinutes: 75, dailyQuestions: 10 },
        { id: 'optional', name: 'Optional Subject', color: '#b45309', dailyMinutes: 120, dailyQuestions: 10 },
        { id: 'csat', name: 'CSAT', color: '#475569', dailyMinutes: 45, dailyQuestions: 15 },
        { id: 'essay', name: 'Answer Writing', color: '#b42318', dailyMinutes: 60, dailyQuestions: 3 }
      ],
      milestones: [
        { id: 'prelims', name: 'UPSC Prelims', dateOffsetDays: 148, completed: false },
        { id: 'mains', name: 'UPSC Mains', dateOffsetDays: 260, completed: false }
      ],
      habits: [
        { id: 'news', name: 'Editorial Reading', unit: 'articles', target: 3 },
        { id: 'anki', name: 'Flashcards / Revision', unit: 'cards', target: 25 }
      ]
    },
    gate: {
      id: 'gate',
      name: 'GATE',
      short: 'GATE',
      description: 'Core engineering subjects, Engineering Maths & Aptitude.',
      marking: { correct: 2, incorrect: -0.66 },
      defaultDailyHours: 5,
      subjects: [
        { id: 'core1', name: 'Core Subjects', color: '#1f4db8', dailyMinutes: 150, dailyQuestions: 25 },
        { id: 'engmath', name: 'Engineering Maths', color: '#0f766e', dailyMinutes: 60, dailyQuestions: 15 },
        { id: 'apt', name: 'General Aptitude', color: '#b45309', dailyMinutes: 45, dailyQuestions: 15 }
      ],
      milestones: [
        { id: 'gate-exam', name: 'GATE Examination', dateOffsetDays: 39, completed: false }
      ],
      habits: [
        { id: 'pyq', name: 'GATE PYQs', unit: 'questions', target: 10 },
        { id: 'notes', name: 'Short Notes Revision', unit: 'min', target: 20 }
      ]
    },
    cat: {
      id: 'cat',
      name: 'CAT / MBA',
      short: 'CAT',
      description: 'VARC, DILR & Quantitative Aptitude with +3 / -1 marking.',
      marking: { correct: 3, incorrect: -1 },
      defaultDailyHours: 4,
      subjects: [
        { id: 'varc', name: 'VARC', color: '#1f4db8', dailyMinutes: 75, dailyQuestions: 12 },
        { id: 'dilr', name: 'DILR', color: '#0f766e', dailyMinutes: 75, dailyQuestions: 8 },
        { id: 'qa', name: 'Quantitative Aptitude', color: '#b45309', dailyMinutes: 90, dailyQuestions: 20 }
      ],
      milestones: [
        { id: 'cat-sim', name: 'SimCAT / Mock Block', dateOffsetDays: 60, completed: false },
        { id: 'cat-exam', name: 'CAT Exam Day', dateOffsetDays: 330, completed: false }
      ],
      habits: [
        { id: 'reading', name: 'Daily RC / Aeon Read', unit: 'passages', target: 3 },
        { id: 'mental', name: 'Mental Math Drill', unit: 'min', target: 15 }
      ]
    },
    custom: {
      id: 'custom',
      name: 'Custom Exam / Study Goal',
      short: 'Custom',
      description: 'Start clean and add your own subjects, targets, and exam dates.',
      marking: { correct: 1, incorrect: 0 },
      defaultDailyHours: 4,
      subjects: [
        { id: 'subj1', name: 'Core Subject', color: '#1f4db8', dailyMinutes: 90, dailyQuestions: 15 },
        { id: 'subj2', name: 'Practice & Revision', color: '#0f766e', dailyMinutes: 60, dailyQuestions: 10 }
      ],
      milestones: [
        { id: 'goal1', name: 'Primary Exam Date', dateOffsetDays: 60, completed: false }
      ],
      habits: [
        { id: 'review', name: 'Daily Recap', unit: 'min', target: 15 }
      ]
    }
  };

  function list() {
    return Object.values(TRACKS);
  }

  function get(id) {
    return TRACKS[id] || TRACKS.custom;
  }

  const SUBJECT_COLORS = ['#1f4db8', '#0f766e', '#b45309', '#475569', '#b42318', '#157a44', '#0e7490', '#6b7280'];

  return { TRACKS, list, get, SUBJECT_COLORS };
})();
