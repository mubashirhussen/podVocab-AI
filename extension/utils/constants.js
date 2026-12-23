export const PREDEFINED_CATEGORIES = [
  'Extreme English & Rhetoric',
  'Academic & Philosophy',
  'Business & Economics',
  'Science & Medicine',
  'Technology & Engineering',
  'Idioms & Expressions',
  'General Knowledge',
  'Other'
];

export const DEFAULT_SETTINGS = {
  backendUrl: 'https://podvocab-ai.vercel.app',
  backendToken: '',
  difficultyLevel: 'Intermediate',
  difficultyFilter: 'Heavy', // 'Heavy' (Intermediate + Hard) | 'Expert' (Hard only) | 'All'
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
  chunkIntervalMs: 7000,
  customCategories: []
};
