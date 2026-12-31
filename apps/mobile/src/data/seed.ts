// Demo seed content. This is the ONLY place sample content lives; screens
// read it through MockRepository. Replace with the Go API (docs 12/14)
// without touching screens.
import {
  AssessmentQuestion, AssessmentType, Conversation, Course, FaqItem, HistoryEntry,
  Lesson, Milestone, Plan, Scenario, TutorMode, UserProfile, VocabularyItem,
} from '../domain/types';

export const seedUser: UserProfile = {
  id: 'user-demo-1', name: 'Alex Morgan', email: 'alex@example.com',
  avatarInitials: 'AM', locale: 'en-US', estimatedLevel: 'B1', joinedAt: '2026-11-02',
};

export const onboardingOptions = {
  goals: [
    { id: 'daily', label: 'Speak confidently in everyday life', icon: 'chatbubbles-outline' },
    { id: 'work', label: 'Improve English for work', icon: 'briefcase-outline' },
    { id: 'study', label: 'Prepare for study', icon: 'school-outline' },
    { id: 'travel', label: 'Travel with confidence', icon: 'airplane-outline' },
    { id: 'exam', label: 'Improve an exam score', icon: 'ribbon-outline' },
    { id: 'fluency', label: 'Build overall fluency', icon: 'trending-up-outline' },
  ],
  experience: [
    { id: 'beginner', label: 'Beginner', detail: 'I know a few words and phrases.' },
    { id: 'elementary', label: 'Elementary', detail: 'I can handle simple everyday exchanges.' },
    { id: 'intermediate', label: 'Intermediate', detail: 'I can talk about familiar topics.' },
    { id: 'upper', label: 'Upper-intermediate', detail: 'I can discuss ideas and opinions.' },
    { id: 'advanced', label: 'Advanced', detail: 'I speak fluently and want polish.' },
    { id: 'unsure', label: 'Not sure', detail: 'Help me find my starting point.' },
  ],
  dailyMinutes: [5, 10, 15, 20, 30],
  interests: ['Daily life', 'Career', 'Technology', 'Travel', 'Culture', 'Study', 'Hobbies', 'Business', 'Entertainment'],
};

export const vocabulary: VocabularyItem[] = [
  { id: 'v-confident', word: 'confident', partOfSpeech: 'adjective', phonetic: '/ˈkɒnfɪdənt/', definition: 'Feeling sure about your abilities.', example: 'She felt confident speaking in the meeting.', translationId: 'percaya diri', related: ['confidence', 'assured', 'certain'], level: 'B1' },
  { id: 'v-schedule', word: 'schedule', partOfSpeech: 'noun / verb', phonetic: '/ˈʃedjuːl/', definition: 'A plan of times for activities; to arrange a time.', example: 'Can we schedule the call for Tuesday?', translationId: 'jadwal / menjadwalkan', related: ['timetable', 'arrange', 'deadline'], level: 'A2' },
  { id: 'v-although', word: 'although', partOfSpeech: 'conjunction', phonetic: '/ɔːlˈðəʊ/', definition: 'Used to introduce a contrast.', example: 'Although it rained, we enjoyed the trip.', translationId: 'meskipun', related: ['though', 'even though', 'despite'], level: 'B1' },
  { id: 'v-improve', word: 'improve', partOfSpeech: 'verb', phonetic: '/ɪmˈpruːv/', definition: 'To become better, or make something better.', example: 'Reading every day will improve your vocabulary.', translationId: 'meningkatkan', related: ['progress', 'develop', 'enhance'], level: 'A2' },
  { id: 'v-journey', word: 'journey', partOfSpeech: 'noun', phonetic: '/ˈdʒɜːni/', definition: 'Travel from one place to another.', example: 'The journey took three hours by train.', translationId: 'perjalanan', related: ['trip', 'voyage', 'route'], level: 'A2' },
  { id: 'v-polite', word: 'polite', partOfSpeech: 'adjective', phonetic: '/pəˈlaɪt/', definition: 'Showing good manners and respect.', example: 'It is polite to say thank you.', translationId: 'sopan', related: ['courteous', 'respectful'], level: 'A2' },
  { id: 'v-deadline', word: 'deadline', partOfSpeech: 'noun', phonetic: '/ˈdedlaɪn/', definition: 'The latest time something must be finished.', example: 'The report deadline is Friday.', translationId: 'tenggat waktu', related: ['due date', 'schedule'], level: 'B1' },
  { id: 'v-suggest', word: 'suggest', partOfSpeech: 'verb', phonetic: '/səˈdʒest/', definition: 'To offer an idea for someone to consider.', example: 'I suggest we start with the easier task.', translationId: 'menyarankan', related: ['recommend', 'propose'], level: 'B1' },
  { id: 'v-menu', word: 'menu', partOfSpeech: 'noun', phonetic: '/ˈmenjuː/', definition: 'The list of food and drinks you can order.', example: 'Could we see the menu, please?', translationId: 'menu', related: ['dish', 'order'], level: 'A1' },
  { id: 'v-order', word: 'order', partOfSpeech: 'verb', phonetic: '/ˈɔːdə/', definition: 'To ask for food or drink in a restaurant.', example: 'I would like to order the soup.', translationId: 'memesan', related: ['menu', 'bill'], level: 'A1' },
  { id: 'v-bill', word: 'bill', partOfSpeech: 'noun', phonetic: '/bɪl/', definition: 'The paper that shows how much you must pay.', example: 'Could we have the bill, please?', translationId: 'tagihan', related: ['pay', 'receipt'], level: 'A1' },
  { id: 'v-delicious', word: 'delicious', partOfSpeech: 'adjective', phonetic: '/dɪˈlɪʃəs/', definition: 'Tasting very good.', example: 'This soup is delicious.', translationId: 'lezat', related: ['tasty', 'yummy'], level: 'A1' },
];

const q = (id: string, prompt: string, options: string[], correctIndex: number, explanation: string) =>
  ({ id, prompt, options, correctIndex, explanation });

export const lessons: Lesson[] = [
  {
    id: 'l-daily-1', courseId: 'c-everyday', title: 'Introducing yourself with confidence', kind: 'speaking', skill: 'speaking',
    objective: 'Introduce yourself, your work, and one interest in 4–5 natural sentences.', durationMinutes: 8, xpReward: 40, level: 'A2',
    vocabularyIds: ['v-confident', 'v-polite'],
    blocks: [
      { id: 'b1', kind: 'explanation', title: 'A simple structure that works', body: 'Name → where you are from → what you do → one interest. Short sentences sound confident.', detail: 'Example: “Hi, I’m Alex. I’m from Jakarta. I work in design, and I enjoy photography.”' },
      { id: 'b2', kind: 'dialogue', title: 'Example dialogue', body: 'Maya: Hi, I don’t think we’ve met. I’m Maya.\nAlex: Nice to meet you, Maya. I’m Alex — I joined the design team last week.\nMaya: Welcome! What do you enjoy outside work?\nAlex: I love street photography, especially on weekends.' },
      { id: 'b3', kind: 'vocabulary', title: 'Key word', body: '', vocabularyId: 'v-confident' },
      { id: 'b4', kind: 'question', title: 'Check your understanding', body: '', question: q('q-daily-1', 'Which opening sounds most natural?', ['I am Alex, designer, photography.', 'Hi, I’m Alex. I work in design and I enjoy photography.', 'Myself Alex. Design work. Photography hobby.'], 1, 'Full sentences with contractions sound natural and confident.') },
      { id: 'b5', kind: 'speaking', title: 'Your turn to speak', body: 'Introduce yourself in 4–5 sentences: name, place, work or study, and one interest.' },
    ],
  },
  {
    id: 'l-daily-2', courseId: 'c-everyday', title: 'Making plans and suggestions', kind: 'mixed', skill: 'speaking',
    objective: 'Suggest a plan, agree on a time, and politely decline.', durationMinutes: 10, xpReward: 45, level: 'A2',
    vocabularyIds: ['v-schedule', 'v-suggest'],
    blocks: [
      { id: 'b1', kind: 'grammar', title: 'Suggesting with “How about…?”', body: 'How about + verb-ing? — “How about meeting on Saturday?”\nShall we + verb? — “Shall we start at nine?”', detail: 'Common mistake: “How about to meet?” Use the -ing form after “How about”.' },
      { id: 'b2', kind: 'dialogue', title: 'Example dialogue', body: 'Alex: How about practising together this weekend?\nMaya: Sounds good. Shall we meet on Saturday morning?\nAlex: Saturday works for me. Let’s schedule it for ten.' },
      { id: 'b3', kind: 'question', title: 'Practice', body: '', question: q('q-daily-2', 'Choose the correct sentence.', ['How about to practise tomorrow?', 'How about practising tomorrow?', 'How about practise tomorrow?'], 1, 'After “How about”, use the verb-ing form.') },
      { id: 'b4', kind: 'speaking', title: 'Your turn', body: 'Suggest a weekend plan to a friend and agree on a time.' },
    ],
  },
  {
    id: 'l-daily-3', courseId: 'c-everyday', title: 'Talking about your day', kind: 'grammar', skill: 'grammar',
    objective: 'Use past simple to describe finished actions yesterday.', durationMinutes: 9, xpReward: 40, level: 'A2',
    vocabularyIds: ['v-improve'],
    blocks: [
      { id: 'b1', kind: 'grammar', title: 'Past simple for finished actions', body: 'Use past simple with finished time markers: yesterday, last night, two days ago.', detail: 'go → went, see → saw, have → had. Common mistake: “I go yesterday.” → “I went yesterday.”' },
      { id: 'b2', kind: 'question', title: 'Practice', body: '', question: q('q-daily-3', 'Yesterday I ___ to the market.', ['go', 'went', 'gone'], 1, '“Yesterday” needs past simple: went.') },
      { id: 'b3', kind: 'writing', title: 'Write three sentences', body: 'Write three sentences about what you did yesterday.' },
    ],
  },
  {
    id: 'l-work-1', courseId: 'c-work', title: 'Meetings: agreeing and disagreeing politely', kind: 'speaking', skill: 'speaking',
    objective: 'Agree, partly agree, and disagree politely in a work meeting.', durationMinutes: 12, xpReward: 55, level: 'B1',
    vocabularyIds: ['v-deadline', 'v-although'],
    blocks: [
      { id: 'b1', kind: 'explanation', title: 'Polite disagreement', body: '“I see your point, although I worry about the deadline.” Acknowledge first, then add your view.' },
      { id: 'b2', kind: 'dialogue', title: 'Example dialogue', body: 'Lead: We could launch next Monday.\nAlex: I see the benefit, although the deadline feels tight. Could we launch on Wednesday instead?\nLead: That works. Let’s update the schedule.' },
      { id: 'b3', kind: 'question', title: 'Practice', body: '', question: q('q-work-1', 'Which is the most polite disagreement?', ['No, that is wrong.', 'I see your point, although I have one concern.', 'I don’t agree. End of discussion.'], 1, 'Acknowledging first keeps the tone professional.') },
      { id: 'b4', kind: 'speaking', title: 'Your turn', body: 'Respond to this proposal: “Let’s move the deadline to tomorrow.” Agree partly and suggest an alternative.' },
    ],
  },
  {
    id: 'l-work-2', courseId: 'c-work', title: 'Writing a clear status update', kind: 'writing', skill: 'writing',
    objective: 'Write a short status update: done, next, blocker.', durationMinutes: 11, xpReward: 50, level: 'B1',
    vocabularyIds: ['v-deadline', 'v-schedule'],
    writingPrompt: 'Write a 60–90 word status update for your team: what you finished, what is next, and one blocker or risk.',
    blocks: [
      { id: 'b1', kind: 'explanation', title: 'The three-part update', body: 'Done → Next → Blocker. One or two sentences each. Specific beats long.' },
      { id: 'b2', kind: 'writing', title: 'Write your update', body: 'Use the writing editor to draft, check feedback, and revise.' },
    ],
  },
  {
    id: 'l-travel-1', courseId: 'c-travel', title: 'At the airport: check-in and delays', kind: 'listening', skill: 'listening',
    objective: 'Understand check-in questions and delay announcements.', durationMinutes: 10, xpReward: 45, level: 'A2',
    vocabularyIds: ['v-journey', 'v-schedule'],
    transcript: 'Agent: Good morning. May I see your passport, please?\nAlex: Here you are. Is the flight on time?\nAgent: I’m afraid it is delayed by forty minutes. Boarding will start at gate twelve at ten thirty.\nAlex: Thank you. Where is gate twelve?\nAgent: Straight ahead, then turn left after security.',
    blocks: [
      { id: 'b1', kind: 'audio', title: 'Listen: check-in conversation', body: 'Play the sample, then answer the questions. Transcript is available if captions are on.' },
      { id: 'b2', kind: 'question', title: 'Comprehension', body: '', question: q('q-travel-1', 'How long is the flight delayed?', ['Four minutes', 'Forty minutes', 'Four hours'], 1, 'The agent says “delayed by forty minutes”.') },
      { id: 'b3', kind: 'question', title: 'Comprehension', body: '', question: q('q-travel-2', 'Where is gate twelve?', ['Turn right before security', 'Straight ahead, then left after security', 'Upstairs near the café'], 1, '“Straight ahead, then turn left after security.”') },
    ],
  },
  {
    id: 'l-travel-2', courseId: 'c-travel', title: 'Asking for directions politely', kind: 'speaking', skill: 'speaking',
    objective: 'Ask for and follow simple directions.', durationMinutes: 8, xpReward: 40, level: 'A2',
    vocabularyIds: ['v-polite', 'v-journey'],
    blocks: [
      { id: 'b1', kind: 'explanation', title: 'Polite openers', body: '“Excuse me, could you tell me how to get to the station?” Then confirm: “So, straight ahead and left at the bank?”' },
      { id: 'b2', kind: 'speaking', title: 'Your turn', body: 'Ask a stranger how to get to the nearest train station, then repeat the directions back.' },
    ],
  },
  {
    id: 'l-grammar-1', courseId: 'c-grammar', title: 'Present perfect vs past simple', kind: 'grammar', skill: 'grammar',
    objective: 'Choose present perfect for experience and past simple for finished time.', durationMinutes: 12, xpReward: 55, level: 'B1',
    vocabularyIds: ['v-although'],
    blocks: [
      { id: 'b1', kind: 'grammar', title: 'The pattern', body: 'Experience (no finished time): “I have visited Kyoto.”\nFinished time: “I visited Kyoto in 2023.”', detail: 'Common mistake: “I have visited Kyoto in 2023.” A finished time marker needs past simple.' },
      { id: 'b2', kind: 'question', title: 'Practice', body: '', question: q('q-gram-1', 'Choose the correct sentence.', ['I have seen that film yesterday.', 'I saw that film yesterday.', 'I have saw that film yesterday.'], 1, '“Yesterday” is finished time, so past simple.') },
      { id: 'b3', kind: 'question', title: 'Practice', body: '', question: q('q-gram-2', '___ you ever tried sushi?', ['Did', 'Have', 'Do'], 1, 'Life experience uses present perfect: Have you ever…?') },
    ],
  },
  {
    id: 'l-grammar-2', courseId: 'c-grammar', title: 'Conditionals for real possibilities', kind: 'grammar', skill: 'grammar',
    objective: 'Use first conditional for real future possibilities.', durationMinutes: 11, xpReward: 50, level: 'B1',
    vocabularyIds: ['v-improve'],
    blocks: [
      { id: 'b1', kind: 'grammar', title: 'If + present, will + verb', body: '“If you practise daily, you will improve.”', detail: 'Common mistake: “If you will practise…” — no “will” in the if-clause.' },
      { id: 'b2', kind: 'question', title: 'Practice', body: '', question: q('q-gram-3', 'If it rains tomorrow, we ___ at home.', ['stay', 'will stay', 'stayed'], 1, 'First conditional: If + present simple, will + verb.') },
    ],
  },
  {
    id: 'l-read-1', courseId: 'c-reading', title: 'Reading: small habits, big progress', kind: 'reading', skill: 'reading',
    objective: 'Read a short article and find the main idea and details.', durationMinutes: 10, xpReward: 45, level: 'B1',
    vocabularyIds: ['v-improve', 'v-confident'],
    article: 'Many learners believe progress needs long study sessions. Research on habit formation suggests the opposite: short, regular practice usually beats occasional marathons. Ten focused minutes a day keeps new words active in memory and lowers the pressure to be perfect. The key is a clear trigger — after breakfast, on the train, before bed — and a task small enough to finish. Over a month, those small sessions add up to hours of practice, and confidence grows because success feels repeatable.',
    blocks: [
      { id: 'b1', kind: 'explanation', title: 'Before you read', body: 'Skim the first sentence of each part. What do you expect the main idea to be?' },
      { id: 'b2', kind: 'question', title: 'Main idea', body: '', question: q('q-read-1', 'What is the main idea?', ['Long sessions are the only way to progress.', 'Short regular practice builds progress and confidence.', 'Memory improves only in the morning.'], 1, 'The article argues small daily sessions beat occasional marathons.') },
      { id: 'b3', kind: 'question', title: 'Detail', body: '', question: q('q-read-2', 'What makes a habit easier to keep?', ['A clear trigger and a small task', 'Studying only when motivated', 'Buying new materials'], 0, '“A clear trigger… and a task small enough to finish.”') },
    ],
  },
  {
    id: 'l-listen-1', courseId: 'c-listening', title: 'Listening: a voicemail from your manager', kind: 'listening', skill: 'listening',
    objective: 'Catch times, changes, and action items in a voicemail.', durationMinutes: 9, xpReward: 45, level: 'B1',
    vocabularyIds: ['v-schedule', 'v-deadline'],
    transcript: 'Hi Alex, this is Sarah. Quick update: tomorrow’s meeting moves from nine to eleven because the client is travelling. Please bring the updated schedule, and could you send the summary before five today? The deadline for the report stays Friday. Thanks!',
    blocks: [
      { id: 'b1', kind: 'audio', title: 'Listen: voicemail', body: 'Play the sample and note the new time and the action items.' },
      { id: 'b2', kind: 'question', title: 'Comprehension', body: '', question: q('q-listen-1', 'What time is the meeting now?', ['Nine', 'Eleven', 'Five'], 1, 'It moves from nine to eleven.') },
      { id: 'b3', kind: 'question', title: 'Comprehension', body: '', question: q('q-listen-2', 'What must Alex send before five?', ['The report', 'The summary', 'The schedule'], 1, '“Send the summary before five today.”') },
    ],
  },
  {
    id: 'l-write-1', courseId: 'c-writing', title: 'Writing: a polite request email', kind: 'writing', skill: 'writing',
    objective: 'Write a polite request with a reason and a clear closing.', durationMinutes: 12, xpReward: 55, level: 'B1',
    vocabularyIds: ['v-polite', 'v-suggest'],
    writingPrompt: 'Write a 70–100 word email to your manager requesting one day of leave next month. Include the date, a brief reason, and how your work will be covered.',
    blocks: [
      { id: 'b1', kind: 'explanation', title: 'Structure', body: 'Greeting → request → reason → coverage plan → thanks → sign-off.' },
      { id: 'b2', kind: 'writing', title: 'Write your email', body: 'Draft in the editor, review suggestions, then revise.' },
    ],
  },
];

export const courses: Course[] = [
  { id: 'c-everyday', title: 'Everyday English', outcome: 'Handle daily conversations with confidence', description: 'Introductions, plans, and talking about your day — the core of everyday speaking.', levelFrom: 'A2', levelTo: 'B1', topics: ['Daily life', 'Culture'], skills: ['speaking', 'grammar', 'vocabulary'], lessonIds: ['l-daily-1', 'l-daily-2', 'l-daily-3'], prerequisites: 'Basic greetings and present simple.', icon: 'chatbubbles-outline', proOnly: false },
  { id: 'c-work', title: 'English for Work', outcome: 'Speak and write clearly at work', description: 'Meetings, polite disagreement, and status updates for professional settings.', levelFrom: 'B1', levelTo: 'B2', topics: ['Career', 'Business'], skills: ['speaking', 'writing'], lessonIds: ['l-work-1', 'l-work-2'], prerequisites: 'Everyday English or B1 estimate.', icon: 'briefcase-outline', proOnly: true },
  { id: 'c-travel', title: 'Travel with Confidence', outcome: 'Navigate airports, hotels, and cities', description: 'Check-in, delays, directions, and polite requests while travelling.', levelFrom: 'A2', levelTo: 'B1', topics: ['Travel'], skills: ['listening', 'speaking'], lessonIds: ['l-travel-1', 'l-travel-2'], prerequisites: 'None.', icon: 'airplane-outline', proOnly: false },
  { id: 'c-grammar', title: 'Grammar Essentials', outcome: 'Use core tenses and conditionals accurately', description: 'Present perfect, past simple, and first conditional with focused practice.', levelFrom: 'B1', levelTo: 'B2', topics: ['Study'], skills: ['grammar'], lessonIds: ['l-grammar-1', 'l-grammar-2'], prerequisites: 'Past simple basics.', icon: 'construct-outline', proOnly: false },
  { id: 'c-reading', title: 'Reading for Fluency', outcome: 'Read articles and find key ideas fast', description: 'Short articles with main-idea and detail questions.', levelFrom: 'B1', levelTo: 'B2', topics: ['Study', 'Culture', 'Technology'], skills: ['reading', 'vocabulary'], lessonIds: ['l-read-1'], prerequisites: 'A2 vocabulary.', icon: 'book-outline', proOnly: false },
  { id: 'c-listening', title: 'Listening Lab', outcome: 'Catch details in real speech', description: 'Voicemails, announcements, and conversations with transcripts.', levelFrom: 'B1', levelTo: 'B2', topics: ['Career', 'Daily life'], skills: ['listening'], lessonIds: ['l-listen-1'], prerequisites: 'None.', icon: 'headset-outline', proOnly: true },
  { id: 'c-writing', title: 'Writing Studio', outcome: 'Write polite, clear emails and updates', description: 'Guided writing with feedback and revision.', levelFrom: 'B1', levelTo: 'B2', topics: ['Career', 'Business'], skills: ['writing'], lessonIds: ['l-write-1'], prerequisites: 'Basic sentence structure.', icon: 'create-outline', proOnly: true },
];

export const tutorModes: TutorMode[] = [
  { id: 'free-talk', title: 'Free Talk', description: 'Open conversation on any topic you like.', icon: 'chatbubbles-outline', proOnly: false, defaultScenarioId: 's-free-day' },
  { id: 'roleplay', title: 'Roleplay', description: 'Act out real situations with a clear goal.', icon: 'people-outline', proOnly: false, defaultScenarioId: 's-role-cafe' },
  { id: 'pronunciation', title: 'Pronunciation', description: 'Practise phrases for clarity and confidence.', icon: 'mic-outline', proOnly: false, defaultScenarioId: 's-pron-phrases' },
  { id: 'interview', title: 'Interview Practice', description: 'Answer common job interview questions.', icon: 'briefcase-outline', proOnly: true, defaultScenarioId: 's-interview-1' },
  { id: 'travel', title: 'Travel English', description: 'Airports, hotels, and getting around.', icon: 'airplane-outline', proOnly: false, defaultScenarioId: 's-travel-hotel' },
  { id: 'workplace', title: 'Workplace English', description: 'Meetings, updates, and small talk at work.', icon: 'business-outline', proOnly: true, defaultScenarioId: 's-work-meeting' },
];

export const scenarios: Scenario[] = [
  { id: 's-free-day', modeId: 'free-talk', title: 'Talk about your week', context: 'A relaxed chat with your tutor.', learnerRole: 'Yourself', tutorRole: 'Friendly tutor', objective: 'Speak for two minutes about your week using past and future forms.', hints: ['Start with one highlight.', 'Use “because” to add reasons.'], openingLine: 'Hi Alex! How has your week been so far?', level: 'B1' },
  { id: 's-role-cafe', modeId: 'roleplay', title: 'Ordering at a café', context: 'You are at a busy café in London.', learnerRole: 'Customer', tutorRole: 'Barista', objective: 'Order a drink and a snack, ask about ingredients, and pay politely.', hints: ['“Could I have…?” is polite.', 'Ask: “Does it contain nuts?”'], openingLine: 'Good morning! What can I get for you today?', level: 'A2' },
  { id: 's-pron-phrases', modeId: 'pronunciation', title: 'Clear everyday phrases', context: 'Short phrases for clarity, not accent.', learnerRole: 'Learner', tutorRole: 'Pronunciation coach', objective: 'Say each phrase clearly with natural stress.', hints: ['Stress the important words.', 'Slow is fine — clarity first.'], openingLine: 'Let’s practise clear phrases together. Repeat after me, or type what you would say.', level: 'A2' },
  { id: 's-interview-1', modeId: 'interview', title: 'Tell me about yourself', context: 'First minutes of a job interview.', learnerRole: 'Candidate', tutorRole: 'Interviewer', objective: 'Give a structured 60-second introduction: present, past, future.', hints: ['Present role → experience → why this job.'], openingLine: 'Thanks for coming in. To start, tell me about yourself.', level: 'B1' },
  { id: 's-travel-hotel', modeId: 'travel', title: 'Checking in at a hotel', context: 'Evening arrival at a city hotel.', learnerRole: 'Guest', tutorRole: 'Receptionist', objective: 'Check in, confirm breakfast time, and ask about late checkout.', hints: ['“I have a reservation under…”'], openingLine: 'Good evening, welcome! Do you have a reservation with us?', level: 'A2' },
  { id: 's-work-meeting', modeId: 'workplace', title: 'Weekly team meeting', context: 'Your team reviews progress and blockers.', learnerRole: 'Team member', tutorRole: 'Team lead', objective: 'Give a status update and raise one blocker politely.', hints: ['Done → next → blocker.'], openingLine: 'Morning Alex. Could you share your update for this week?', level: 'B1' },
];

export const pronunciationPhrases = [
  { id: 'p1', phrase: 'Could you say that again, please?', focus: 'Polite request intonation', level: 'A1' },
  { id: 'p2', phrase: 'I would like a table for two.', focus: 'Linking: “table_for”', level: 'A1' },
  { id: 'p3', phrase: 'The meeting starts at three thirty.', focus: 'Word stress: MEET-ing, THIR-ty', level: 'A2' },
  { id: 'p4', phrase: 'Although it was difficult, we finished on time.', focus: 'Contrast stress on “although”', level: 'B1' },
];

export const assessmentTypes: AssessmentType[] = [
  { id: 'placement', title: 'Placement test', description: 'Find your starting level and a personal learning path.', durationMinutes: 12, skills: ['grammar', 'vocabulary', 'listening', 'reading', 'speaking', 'writing'], affectsPath: true, timed: true, retakePolicy: 'After you submit, you can retake after 14 days. Abandoning before you submit does not lock you out — you can start again right away.' },
  { id: 'skill-check', title: 'Skill check', description: 'A short check of one skill area with feedback.', durationMinutes: 6, skills: ['grammar', 'vocabulary'], affectsPath: false, timed: false, retakePolicy: 'Retake any time.' },
  { id: 'lesson-quiz', title: 'Lesson quiz', description: 'Review questions from your recent lessons.', durationMinutes: 5, skills: ['vocabulary', 'grammar'], affectsPath: false, timed: false, retakePolicy: 'Retake any time.' },
  { id: 'periodic-review', title: 'Periodic review', description: 'Monthly review across skills to update your estimate.', durationMinutes: 15, skills: ['speaking', 'listening', 'reading', 'writing', 'grammar', 'vocabulary'], affectsPath: true, timed: true, retakePolicy: 'Once per month.' },
  // Demo mirrors the real A1–C1 level banks (audit L10).
  ...(['A1', 'A2', 'B1', 'B2', 'C1'] as const).map((level) => ({
    id: `level-${level.toLowerCase()}`, title: `${level} Final Assessment`,
    description: `Check the ${level} course material.`,
    durationMinutes: 20, skills: ['grammar', 'vocabulary', 'reading', 'listening'] as AssessmentType['skills'],
    affectsPath: false, timed: true, retakePolicy: 'Retake any time.',
  })),
];

// Demo-only assessment bank (SECURITY_GATE item 20): these questions
// exist ONLY in the explicit demo build and deliberately differ from
// every server bank (placement aq1-aq10, level banks aq-<level>-<n>).
// The demo build scores locally, so its keys ship in the bundle;
// reusing server questions here would leak the real answer keys to
// anyone who extracts the production bundle.
export const assessmentQuestions: AssessmentQuestion[] = [
  { id: 'demo-aq1', kind: 'multiple-choice', skill: 'grammar', prompt: 'Demo: They ___ football on Sundays.', options: ['plays', 'play', 'playing', 'played yesterday'], correctIndex: 1, explanation: 'Demo explanation: plural subject takes the base verb.', points: 10 },
  { id: 'demo-aq2', kind: 'multiple-choice', skill: 'grammar', prompt: 'Demo: I have known her ___ 2019.', options: ['for', 'from', 'since', 'at'], correctIndex: 2, explanation: 'Demo explanation: use "since" with a starting point.', points: 10 },
  { id: 'demo-aq3', kind: 'fill-in', skill: 'vocabulary', prompt: 'Demo: Complete: "Please put the meeting in my ___ so I do not forget." (a book of dates)', acceptedAnswers: ['diary', 'calendar'], explanation: 'Demo explanation: a diary/calendar holds dates.', points: 10 },
  { id: 'demo-aq4', kind: 'multiple-choice', skill: 'vocabulary', prompt: 'Demo: "Brave" is closest in meaning to…', options: ['afraid', 'courageous', 'quiet', 'tired'], correctIndex: 1, explanation: 'Demo explanation: brave means courageous.', points: 10 },
  { id: 'demo-aq5', kind: 'listening', skill: 'listening', prompt: 'Demo: Listen to the announcement. Which gate does the flight leave from?', transcript: 'Demo announcement: Flight demo leaves from gate nine, not gate four.', options: ['Gate four', 'Gate nine', 'Gate twelve'], correctIndex: 1, explanation: 'Demo explanation: the gate changed to nine.', points: 10 },
  { id: 'demo-aq6', kind: 'reading', skill: 'reading', prompt: 'Demo: Read the notice. What should members do?', passage: 'Demo notice: Gym members must bring a towel and wipe equipment after use.', options: ['Bring a towel', 'Pay in cash only', 'Arrive before six'], correctIndex: 0, explanation: 'Demo explanation: the notice asks for a towel.', points: 10 },
  { id: 'demo-aq7', kind: 'matching', skill: 'vocabulary', prompt: 'Demo: Match each word with its meaning.', pairs: [
    { left: 'ancient', right: 'very old' },
    { left: 'rapid', right: 'very fast' },
    { left: 'borrow', right: 'take for a short time' },
  ], explanation: 'Demo explanation: ancient = very old; rapid = very fast; borrow = take for a short time.', points: 15 },
  { id: 'demo-aq8', kind: 'multiple-choice', skill: 'grammar', prompt: 'Demo: If it ___ tomorrow, we will stay home.', options: ['rain', 'rains', 'rained yesterday', 'raining'], correctIndex: 1, explanation: 'Demo explanation: first conditional uses present simple.', points: 10 },
  { id: 'demo-aq9', kind: 'spoken', skill: 'speaking', prompt: 'Demo: Say (or type) 2–3 sentences: What is your favourite place in your town?', explanation: 'Demo rubric: clear place, reasons, enough detail.', points: 15 },
  { id: 'demo-aq10', kind: 'writing', skill: 'writing', prompt: 'Demo: Write 2–3 sentences: thank a friend for helping you move house.', explanation: 'Demo rubric: clear thanks, specific help, polite tone.', points: 15 },
];

export const plans: Plan[] = [
  // Slugs/names/benefits mirror the API plans (premium /
  // premium-annual) so demo and real mode tell the same story:
  // 7-day trial from sign-up, then 20 voice minutes once on Free.
  { id: 'free', name: 'Free', tagline: 'Start learning every day', priceLabel: 'Rp0', amountMinor: 0, currency: 'IDR', interval: 'free',
    benefits: ['All A1–C1 courses', '20 voice tutor minutes once after your 7-day Premium trial', '30 text messages per day', 'Placement test (retake every 14 days)'],
    limits: [
      { label: 'Voice minutes', value: '20 once after trial' }, { label: 'Voice practice', value: 'Basic phrases' },
      { label: 'Courses', value: 'All A1–C1 courses' }, { label: 'Assessments', value: 'Placement + quizzes' },
      { label: 'Insights', value: 'Basic' }, { label: 'Your path', value: 'Goal-based path' },
      { label: 'Streak freeze', value: '—' },
    ] },
  { id: 'premium', name: 'Premium Monthly', tagline: 'Full practice, billed monthly', priceLabel: 'Rp49.000', amountMinor: 49000, currency: 'IDR', interval: 'month',
    benefits: ['300 voice tutor minutes per month', 'Premium tutor modes (Interview, Workplace)', '300 text messages per day', '100 writing feedback per day', '7-day free Premium trial for new accounts', '1 streak freeze per month (automatic)'],
    limits: [
      { label: 'Voice minutes', value: '300 / month' }, { label: 'Voice practice', value: 'Full sessions' },
      { label: 'Courses', value: 'All A1–C1 courses' }, { label: 'Assessments', value: 'Placement + quizzes' },
      { label: 'Insights', value: 'Detailed trends' }, { label: 'Your path', value: 'Adaptive path' },
      { label: 'Streak freeze', value: '1 / month (automatic)' },
    ] },
  { id: 'premium-annual', name: 'Premium Annual', tagline: 'Best value, billed yearly', priceLabel: 'Rp399.000', amountMinor: 399000, currency: 'IDR', interval: 'year', recommended: true,
    benefits: ['Everything in Premium Monthly', '300 voice tutor minutes every month', 'Premium tutor modes (Interview, Workplace)', '7-day free Premium trial for new accounts', '1 streak freeze per month (automatic)'],
    limits: [
      { label: 'Voice minutes', value: '300 / month' }, { label: 'Voice practice', value: 'Full sessions' },
      { label: 'Courses', value: 'All A1–C1 courses' }, { label: 'Assessments', value: 'Placement + quizzes' },
      { label: 'Insights', value: 'Detailed trends' }, { label: 'Your path', value: 'Adaptive path' },
      { label: 'Streak freeze', value: '1 / month (automatic)' },
    ] },
];

export const milestones: Milestone[] = [
  { id: 'm-first-lesson', title: 'First lesson', description: 'Complete your first lesson.', icon: 'flag-outline', target: 1, metric: 'lessons' },
  { id: 'm-first-conversation', title: 'First conversation', description: 'Finish your first tutor conversation.', icon: 'chatbubble-outline', target: 1, metric: 'conversations' },
  { id: 'm-xp-500', title: '500 XP', description: 'Earn 500 total XP.', icon: 'flash-outline', target: 500, metric: 'xp' },
  { id: 'm-xp-1000', title: '1,000 XP', description: 'Earn 1,000 total XP.', icon: 'trophy-outline', target: 1000, metric: 'xp' },
  { id: 'm-lessons-5', title: 'Five lessons', description: 'Complete five lessons.', icon: 'book-outline', target: 5, metric: 'lessons' },
  { id: 'm-streak-7', title: 'Seven-day streak', description: 'Learn seven days in a row.', icon: 'flame-outline', target: 7, metric: 'streak' },
  { id: 'm-streak-14', title: 'Fourteen-day streak', description: 'Learn fourteen days in a row.', icon: 'flame', target: 14, metric: 'streak' },
  { id: 'm-words-10', title: 'Word collector', description: 'Save ten vocabulary words.', icon: 'bookmark-outline', target: 10, metric: 'words' },
  { id: 'm-conv-5', title: 'Conversation starter', description: 'Finish five tutor conversations.', icon: 'chatbubbles-outline', target: 5, metric: 'conversations' },
];

export const seedHistory: HistoryEntry[] = [
  { id: 'h1', date: '2026-12-22', title: 'Introducing yourself with confidence', type: 'lesson', durationMinutes: 8, scoreLabel: 'Completed', xpEarned: 40, lessonId: 'l-daily-1' },
  { id: 'h2', date: '2026-12-21', title: 'Free Talk — Talk about your week', type: 'conversation', durationMinutes: 6, scoreLabel: 'Feedback given', xpEarned: 25 },
  { id: 'h3', date: '2026-12-20', title: 'Skill check — grammar & vocabulary', type: 'assessment', durationMinutes: 6, scoreLabel: '80/100', xpEarned: 30 },
  { id: 'h4', date: '2026-12-19', title: 'At the airport: check-in and delays', type: 'lesson', durationMinutes: 10, scoreLabel: 'Completed', xpEarned: 45, lessonId: 'l-travel-1' },
];

export const seedConversations: Conversation[] = [
  { id: 'conv-seed-1', modeId: 'free-talk', scenarioId: 's-free-day', title: 'Talk about your week', startedAt: '2026-12-21', durationMinutes: 6,
    summary: 'Good use of past forms. Next: add reasons with “because”.',
    messages: [
      { id: 'cm1', speaker: 'tutor', text: 'Hi Alex! How has your week been so far?', at: '2026-12-21T09:00:00Z' },
      { id: 'cm2', speaker: 'learner', text: 'It was busy but good. I finished a big project.', at: '2026-12-21T09:01:00Z' },
      { id: 'cm3', speaker: 'tutor', text: 'Great work — “I finished” is exactly right for a completed action. What was the project about?', at: '2026-12-21T09:01:30Z' },
    ] },
];

export const faqs: FaqItem[] = [
  { id: 'f1', category: 'Learning', question: 'How is my level estimated?', answer: 'From placement answers, lesson results, and tutor practice. It is a learning estimate, not an official CEFR certificate.' },
  { id: 'f2', category: 'Learning', question: 'Can I change my goal or daily target?', answer: 'Yes. Open Profile → Learning preferences. Changes apply to your path immediately.' },
  { id: 'f3', category: 'Voice', question: 'When is the microphone active?', answer: 'Only during a voice session you start, with a visible indicator. You can always choose text practice instead.' },
  { id: 'f4', category: 'Voice', question: 'Are my recordings kept?', answer: 'You control retention in Profile → Privacy and data. The default keeps audio only for the session.' },
  { id: 'f5', category: 'Subscription', question: 'How do I cancel Premium?', answer: 'Profile → Subscription → Cancel subscription. You keep Premium until the end of the paid period.' },
  { id: 'f6', category: 'Subscription', question: 'What happens when I reach my voice minutes?', answer: 'Lessons, reviews, and saved words stay available. New accounts start with a 7-day Premium trial with 300 voice minutes. After the trial you get 20 voice minutes once — they do not refill monthly. Premium voice minutes refill monthly on the reset date shown in Usage; text and writing limits reset daily.' },
  { id: 'f9', category: 'Subscription', question: 'How does the 7-day Premium trial work?', answer: 'Every new account gets Premium free for 7 days from sign-up, with the full 300 voice minutes. No card is asked and there is no automatic charge when the trial ends — it simply stops, and you then get 20 voice minutes once. Buying Premium during the trial extends your access from the end of the trial. The trial is once per account and cannot be cancelled because there is nothing to bill.' },
  { id: 'f10', category: 'Learning', question: 'What is a streak freeze?', answer: 'Premium (including the trial) includes 1 streak freeze per calendar month in your timezone. If you miss a day, it is used automatically to keep your streak alive and you get a notification. Free accounts do not get a freeze.' },
  { id: 'f8', category: 'Subscription', question: 'How do I pay for Premium?', answer: 'Premium Monthly is Rp49.000 for one month. When checkout is configured, Plans opens a secure Midtrans page where you can pay by QRIS, e-wallet, virtual account, or card. Premium activates automatically after Midtrans confirms your payment to LERIVO; if checkout is not configured yet, the app says so and no payment is taken.' },
  { id: 'f7', category: 'Account', question: 'How do I export or delete my data?', answer: 'Profile → Privacy and data offers export and deletion requests with confirmation.' },
];

export const legalDocs = {
  terms: 'LERIVO demo terms. This build is a local UI demonstration: no account is created on a server, no payment is processed, and sample prices are not an offer. Production terms must be published before release.',
  privacy: 'LERIVO demo privacy note. In this build, everything you enter stays in memory on this device and is cleared when the app restarts. Production privacy policy, audio retention, and AI processing disclosures must be finalized before release.',
};
