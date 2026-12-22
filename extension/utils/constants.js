export const PREDEFINED_CATEGORIES = [
  'Artificial Intelligence',
  'Machine Learning',
  'Deep Learning',
  'Data Science',
  'Python',
  'Java',
  'JavaScript',
  'Web Development',
  'Backend Development',
  'Frontend Development',
  'Cloud Computing',
  'DevOps',
  'Cybersecurity',
  'Database',
  'Networking',
  'Software Engineering',
  'Mathematics',
  'Science',
  'Business',
  'General Knowledge',
  'Other'
];

export const DEFAULT_SETTINGS = {
  backendUrl: 'http://127.0.0.1:8000',
  backendToken: '',
  difficultyLevel: 'Intermediate',
  difficultyFilter: 'All', // 'All' | 'Heavy' | 'Expert'
  autoDetect: true,
  autoSave: true,
  audioCaptureConsent: false,
  preferCaptions: true,
  silentCaptions: true,
  pauseOnTermClick: false,
  speakInsteadOfPodcast: true,
  autoResumeAfterMeaning: true,
  showFloatingPanel: true,
  notificationsEnabled: true,
  chunkIntervalMs: 6000,
  customCategories: []
};
