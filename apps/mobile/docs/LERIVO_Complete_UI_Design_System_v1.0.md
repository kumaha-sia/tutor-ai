# LERIVO — Complete UI Design System
**Version:** 1.0  
**Product:** LERIVO — AI-powered English learning platform  
**Target:** Global  
**Platforms:** iOS and Android (React Native + TypeScript)  
**Design direction:** Premium Modern  
**Theme support:** Light, Dark, System  
**Status:** Product design specification / implementation handoff

---

## 1. Product and brand foundation

### 1.1 Brand positioning
LERIVO is a personal AI-powered English learning platform that helps learners build practical communication skills through structured learning, adaptive practice, real-time voice interaction, assessment, and measurable progress.

**Brand promise:** Your voice. Your growth.

**Product tagline:** A smarter way to learn English.

### 1.2 Brand attributes
- **Intelligent:** useful, context-aware AI assistance without feeling robotic.
- **Confident:** encourages learners without judging or shaming mistakes.
- **Premium:** precise typography, restrained color, clear hierarchy, polished motion.
- **Human:** friendly tutor presence, natural conversation, supportive feedback.
- **Global:** culturally neutral, localization-ready, accessible across regions.

### 1.3 Brand voice
Use concise, encouraging, specific language. Avoid childish praise, excessive exclamation marks, and language that makes learners feel embarrassed.

| Situation | Preferred copy | Avoid |
|---|---|---|
| Correct answer | “Great work. You used the past tense correctly.” | “YOU ARE A GENIUS!!!” |
| Mistake | “Almost. Try using ‘went’ for a completed action.” | “Wrong.” |
| Voice permission | “Allow microphone access to practice speaking.” | “We need your mic.” |
| Loading AI | “Preparing your practice…” | “AI is thinking…” |
| Low confidence | “Let’s try a simpler example first.” | “Your English is poor.” |

### 1.4 Naming and legal note
LERIVO is a working brand candidate. Before public release, verify trademark availability in target markets, app-store naming conflicts, domains, and social handles. Do not treat this design document as legal clearance.

---

## 2. Design principles

1. **Learning first:** every screen should make the next useful learning action obvious.
2. **One primary action:** each screen should have one visually dominant CTA.
3. **Progress without pressure:** show progress and streaks as encouragement, never punishment.
4. **Voice is a first-class interaction:** microphone, recording, playback, and connection states must be unmistakable.
5. **Explain AI feedback:** show what changed, why it matters, and how to improve.
6. **Accessible by default:** contrast, dynamic text, touch target size, captions, and reduced motion are baseline requirements.
7. **Theme parity:** light and dark themes must have equivalent hierarchy, readability, and interaction affordances.
8. **Localization-ready:** support longer translated strings, pluralization, date/number formats, and right-to-left layout where applicable.

---

## 3. Visual identity

### 3.1 Logo concept
The proposed mark combines:
- A stylized **L** for Lerivo / Learning.
- A voice waveform to represent speaking and listening.
- An upward motion cue to represent growth and progress.

Logo variants:
- Primary: violet symbol + wordmark on light surface.
- Reverse: white wordmark + violet/lavender symbol on dark surface.
- Symbol-only: app icon, avatar badge, compact navigation.
- Monochrome: single-color use for small or constrained contexts.

Do not use the logo as a decorative watermark behind important text. Maintain clear space equal to the symbol's inner height around the mark.

### 3.2 Color tokens

#### Light theme
| Token | Hex | Usage |
|---|---:|---|
| `color.bg.canvas` | `#F7F6F2` | Main app background |
| `color.bg.surface` | `#FFFFFF` | Cards and sheets |
| `color.bg.surface.subtle` | `#F0EFF8` | Secondary containers |
| `color.bg.elevated` | `#FFFFFF` | Modal and floating surfaces |
| `color.text.primary` | `#19182A` | Main text |
| `color.text.secondary` | `#68677A` | Supporting text |
| `color.text.tertiary` | `#9291A2` | Hints and metadata |
| `color.text.inverse` | `#FFFFFF` | Text on strong fills |
| `color.border.default` | `#E5E3EF` | Standard borders |
| `color.border.strong` | `#C9C6DA` | Emphasized borders |
| `color.brand.primary` | `#7562E8` | Primary actions |
| `color.brand.primary.hover` | `#6551D7` | Pressed/hovered |
| `color.brand.primary.soft` | `#EEEAFE` | Soft brand surface |
| `color.brand.secondary` | `#A99BFF` | Secondary accent |
| `color.brand.deep` | `#29234F` | Deep brand surface |
| `color.status.success` | `#168A65` | Success |
| `color.status.warning` | `#B97819` | Warning |
| `color.status.danger` | `#C34D5A` | Error/destructive |
| `color.status.info` | `#397BC5` | Informational |
| `color.focus.ring` | `#8D7CFF` | Keyboard/accessibility focus |

#### Dark theme
| Token | Hex | Usage |
|---|---:|---|
| `color.bg.canvas` | `#11111B` | Main app background |
| `color.bg.surface` | `#1B1B29` | Cards and sheets |
| `color.bg.surface.subtle` | `#242438` | Secondary containers |
| `color.bg.elevated` | `#29293D` | Modal and floating surfaces |
| `color.text.primary` | `#F5F3FF` | Main text |
| `color.text.secondary` | `#C0BED2` | Supporting text |
| `color.text.tertiary` | `#9290A8` | Hints and metadata |
| `color.text.inverse` | `#19182A` | Text on bright fills |
| `color.border.default` | `#35354B` | Standard borders |
| `color.border.strong` | `#4A4963` | Emphasized borders |
| `color.brand.primary` | `#9A8BFF` | Primary actions |
| `color.brand.primary.hover` | `#B0A5FF` | Pressed/hovered |
| `color.brand.primary.soft` | `#302B50` | Soft brand surface |
| `color.brand.secondary` | `#B9AEFF` | Secondary accent |
| `color.brand.deep` | `#211D3B` | Deep brand surface |
| `color.status.success` | `#54C69A` | Success |
| `color.status.warning` | `#E9B45F` | Warning |
| `color.status.danger` | `#F07D88` | Error/destructive |
| `color.status.info` | `#79B5F2` | Informational |
| `color.focus.ring` | `#B0A5FF` | Keyboard/accessibility focus |

**Color rules**
- Do not use brand violet for long paragraphs or low-contrast text.
- Status colors must always be paired with text, icon, or shape; never communicate status by color alone.
- Gradients are decorative accents, not the default background for every card.
- Keep primary CTA contrast at WCAG 2.2 AA minimum for text and controls.

### 3.3 Gradient tokens
| Token | Light | Dark |
|---|---|---|
| `gradient.brand` | `#7562E8 → #A99BFF` | `#7562E8 → #B9AEFF` |
| `gradient.hero` | `#29234F → #7562E8` | `#171629 → #5143A3` |
| `gradient.progress` | `#7562E8 → #B9AEFF` | `#9A8BFF → #7562E8` |

Use gradients for hero areas, onboarding illustrations, selected states, and occasional emphasis. Avoid gradients on dense data surfaces.

### 3.4 Typography
Recommended family: **Inter** (primary) or **Manrope** (brand-forward alternative). Use one family consistently for the first release.

| Style | Size / line height | Weight | Usage |
|---|---|---|---|
| Display | 32 / 38 | 700 | Onboarding hero |
| H1 | 28 / 34 | 700 | Main screen heading |
| H2 | 24 / 30 | 700 | Section heading |
| H3 | 20 / 26 | 650 | Card heading |
| H4 | 18 / 24 | 600 | Subsection |
| Body large | 16 / 24 | 400 | Main reading text |
| Body | 14 / 21 | 400 | Standard body |
| Body medium | 14 / 21 | 600 | Emphasis |
| Caption | 12 / 17 | 400 | Metadata |
| Label | 12 / 16 | 600 | Field labels |
| Button | 15 / 20 | 600 | CTA |
| Metric | 28 / 34 | 700 | Scores and KPIs |

Typography rules:
- Use sentence case for headings and buttons.
- Avoid all-caps except short labels and abbreviations such as CEFR.
- Use tabular numerals for scores, timers, and progress values.
- Respect system text scaling; avoid fixed-height text containers.

### 3.5 Spacing and layout
Base spacing unit: **4 dp**.

| Token | Value |
|---|---:|
| `space.1` | 4 |
| `space.2` | 8 |
| `space.3` | 12 |
| `space.4` | 16 |
| `space.5` | 20 |
| `space.6` | 24 |
| `space.8` | 32 |
| `space.10` | 40 |
| `space.12` | 48 |
| `space.16` | 64 |

Layout guidance:
- Screen horizontal padding: 20 dp (compact) / 24 dp (regular).
- Card internal padding: 16–20 dp.
- Section spacing: 24–32 dp.
- Minimum touch target: 44 × 44 dp (prefer 48 × 48 dp).
- Respect safe areas, keyboard insets, and bottom navigation.
- Use responsive constraints rather than device-specific fixed widths.

### 3.6 Radius, border, elevation
| Token | Value | Usage |
|---|---:|---|
| `radius.sm` | 8 | Chips, small controls |
| `radius.md` | 12 | Inputs, compact cards |
| `radius.lg` | 16 | Standard cards |
| `radius.xl` | 22 | Feature cards, sheets |
| `radius.pill` | 999 | Pills, avatars |
| `border.width.default` | 1 | Standard border |
| `elevation.card` | 1–2 | Subtle card separation |
| `elevation.modal` | 8 | Modal / sheet |

Prefer borders and surface contrast over heavy shadows. In dark mode, use tonal elevation and borders rather than large black shadows.

---

## 4. Iconography, imagery, and motion

### 4.1 Icons
- Use a consistent rounded outline icon family (Lucide-style).
- Standard sizes: 16, 20, 24, 32 dp.
- Use filled icons only for selected navigation or strong status.
- Never mix outline, filled, and 3D icon families in the same functional row.

### 4.2 AI Tutor character
The AI Tutor is a product character, not a substitute for the user's identity.
- Keep facial design friendly, mature, and globally approachable.
- Provide a static fallback avatar for low bandwidth and reduced motion.
- Character appearance must not imply a single nationality or accent.
- Avoid placing character art behind dense text.
- Allow users to choose from multiple tutor appearances in a future personalization release; do not make the character's appearance a proxy for tutor quality.

### 4.3 Illustration and photography
- Use a restrained mix of editorial photography, simple illustrations, and tutor character art.
- Learning examples should depict varied people, settings, and accents.
- Provide captions or transcripts for instructional video/audio.
- Use image placeholders with fixed aspect ratio to avoid layout shifts.

### 4.4 Motion
| Motion | Duration | Use |
|---|---:|---|
| Micro interaction | 120–160 ms | Button press, chip select |
| Standard transition | 180–240 ms | Screen and card transitions |
| Sheet/modal | 220–280 ms | Bottom sheets |
| Celebration | 350–600 ms | Milestone, completed lesson |
| Voice waveform | Continuous | Only while recording/playback active |

Motion rules:
- Use easing that feels responsive, not bouncy by default.
- Respect Reduce Motion / system accessibility settings.
- Never animate a score in a way that misrepresents the final result.
- Avoid distracting loops on the dashboard.

---

## 5. Theme architecture and design tokens

### 5.1 Theme modes
- `light`: always use light tokens.
- `dark`: always use dark tokens.
- `system`: follow operating system preference.
- Persist user preference in profile settings; default to `system`.
- Theme changes should apply immediately without requiring app restart.

### 5.2 Semantic tokens
Components must consume semantic tokens (`background`, `surface`, `textPrimary`, `border`, `primary`) rather than hard-coded hex values.

Suggested TypeScript contract:

```ts
export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppTheme {
  mode: 'light' | 'dark';
  colors: {
    canvas: string;
    surface: string;
    surfaceSubtle: string;
    elevated: string;
    textPrimary: string;
    textSecondary: string;
    textTertiary: string;
    textInverse: string;
    border: string;
    borderStrong: string;
    primary: string;
    primaryPressed: string;
    primarySoft: string;
    secondary: string;
    success: string;
    warning: string;
    danger: string;
    info: string;
    focus: string;
  };
  spacing: Record<string, number>;
  radius: Record<string, number>;
}
```

### 5.3 Example theme implementation

```ts
export const lightTheme: AppTheme = {
  mode: 'light',
  colors: {
    canvas: '#F7F6F2',
    surface: '#FFFFFF',
    surfaceSubtle: '#F0EFF8',
    elevated: '#FFFFFF',
    textPrimary: '#19182A',
    textSecondary: '#68677A',
    textTertiary: '#9291A2',
    textInverse: '#FFFFFF',
    border: '#E5E3EF',
    borderStrong: '#C9C6DA',
    primary: '#7562E8',
    primaryPressed: '#6551D7',
    primarySoft: '#EEEAFE',
    secondary: '#A99BFF',
    success: '#168A65',
    warning: '#B97819',
    danger: '#C34D5A',
    info: '#397BC5',
    focus: '#8D7CFF',
  },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '2xl': 32 },
  radius: { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 },
};

export const darkTheme: AppTheme = {
  mode: 'dark',
  colors: {
    canvas: '#11111B',
    surface: '#1B1B29',
    surfaceSubtle: '#242438',
    elevated: '#29293D',
    textPrimary: '#F5F3FF',
    textSecondary: '#C0BED2',
    textTertiary: '#9290A8',
    textInverse: '#19182A',
    border: '#35354B',
    borderStrong: '#4A4963',
    primary: '#9A8BFF',
    primaryPressed: '#B0A5FF',
    primarySoft: '#302B50',
    secondary: '#B9AEFF',
    success: '#54C69A',
    warning: '#E9B45F',
    danger: '#F07D88',
    info: '#79B5F2',
    focus: '#B0A5FF',
  },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '2xl': 32 },
  radius: { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 },
};
```

---

## 6. Component library

All components must support light/dark themes, loading/disabled states where applicable, accessibility labels, and localization.

### 6.1 Buttons
Variants:
- `primary`: one dominant action.
- `secondary`: bordered or tonal action.
- `tertiary`: text action.
- `destructive`: irreversible action.
- `icon`: compact icon-only action with accessible label.

Sizes:
- `large`: 52 dp height.
- `medium`: 48 dp height.
- `small`: 40 dp height.

States: default, pressed, focused, loading, disabled.

Rules:
- Loading buttons retain width and label context.
- Do not show multiple primary buttons in the same visual group.
- Destructive actions require confirmation when data loss or billing impact is possible.

### 6.2 Inputs
Types: text, email, password, search, numeric, multiline.

States: idle, focused, filled, error, success, disabled, read-only.

Requirements:
- Persistent label; placeholder is not the only label.
- Password visibility toggle.
- Inline validation after blur or submit, not on every keystroke.
- Error message explains how to fix the problem.
- Support autofill and password managers.

### 6.3 Cards
- `StandardCard`: neutral content container.
- `FeatureCard`: one highlighted learning action.
- `LessonCard`: lesson title, skill, duration, level, completion state.
- `TutorCard`: tutor portrait, availability, quick action.
- `ProgressCard`: metric, delta, context, chart or progress bar.
- `PlanCard`: subscription plan and feature comparison.

### 6.4 Chips and tags
Variants: filter, selection, topic suggestion, CEFR level, status.

Selected state must use more than color: border/fill plus checkmark or icon.

### 6.5 Progress components
- Linear progress: lessons, course completion, XP.
- Circular progress: assessment score or daily goal.
- Skill bars: speaking, listening, reading, writing.
- Streak indicator: consecutive learning days.
- CEFR badge: Pre-A1, A1, A2, B1, B2, C1, C2.

Never imply a learner's official CEFR certification unless the product actually provides a recognized assessment and credential.

### 6.6 Navigation
Bottom navigation (mobile):
1. Home
2. Learn
3. AI Tutor
4. Progress
5. Profile

Rules:
- Active item has icon + label + clear selected state.
- Keep labels visible; do not rely on icons alone.
- Preserve navigation state when switching tabs.
- Hide or adapt bottom navigation during immersive voice practice and full-screen assessment.

### 6.7 Feedback and system components
- Toast: transient, non-critical confirmation.
- Banner: persistent important information.
- Dialog: confirmation or focused decision.
- Bottom sheet: contextual options.
- Empty state: explanation + next action.
- Skeleton: layout-matched loading state.
- Error state: plain-language issue + retry / fallback.
- Offline banner: clear indication of unavailable network-dependent features.

### 6.8 Audio and voice components
- Microphone permission explainer.
- Recording control with elapsed time.
- Waveform visualizer.
- Mute / pause / stop controls.
- Audio playback with speed selector.
- Transcript with speaker labels.
- Connection state: connecting, connected, reconnecting, disconnected.
- Recording state: ready, recording, processing, complete, failed.

Voice recording must have an explicit start and stop interaction. Never record in the background without a clear user action and visible indication.

---

## 7. Information architecture

### 7.1 Primary navigation
- **Home:** daily goal, recommended next action, continue learning, streak, recent progress.
- **Learn:** courses, lessons, skill categories, saved content, learning path.
- **AI Tutor:** conversation, roleplay, free talk, pronunciation practice.
- **Progress:** CEFR estimate, skill breakdown, history, milestones.
- **Profile:** account, preferences, subscription, privacy, help.

### 7.2 Secondary areas
- Onboarding and placement test.
- Authentication and account recovery.
- Assessment center.
- Subscription and billing.
- Notifications and reminders.
- Help center and feedback.
- Legal, privacy, and consent.

---

## 8. Screen specifications

Each screen must define: purpose, primary action, content hierarchy, states, and key interactions.

### A. Splash and onboarding

#### A1. Splash
**Purpose:** establish brand and initialize the app.  
**Elements:** LERIVO symbol, wordmark, subtle progress indicator.  
**Behavior:** route to onboarding, sign-in, or Home depending on session and onboarding completion.  
**States:** initial loading, update required, offline startup, startup failure.  
**Do not:** hold users on an indefinite animation.

#### A2. Welcome
**Headline:** “Speak English with confidence.”  
**Supporting copy:** “Build real-world English skills with a personal AI learning companion.”  
**Primary CTA:** Get started.  
**Secondary CTA:** I already have an account.  
**Visual:** tutor character or restrained abstract voice illustration.

#### A3. Learning goal
**Question:** “What would you like to achieve?”  
Options:
- Speak confidently in everyday life.
- Improve English for work.
- Prepare for study.
- Travel with confidence.
- Improve an exam score.
- Build overall fluency.

Allow multiple selections. Explain that the goal can be changed later.

#### A4. Current experience
**Question:** “How would you describe your English today?”  
Options: Beginner, Elementary, Intermediate, Upper-intermediate, Advanced, Not sure.  
Do not present this self-selection as a verified CEFR result.

#### A5. Daily commitment
Options: 5, 10, 15, 20, or 30 minutes per day.  
Explain that the target is flexible and can be changed.

#### A6. Learning interests
Topic chips: daily life, career, technology, travel, culture, study, hobbies, business, entertainment.  
Use selected interests to personalize examples and roleplays.

#### A7. Learning plan preview
Show a provisional plan:
- Estimated starting level (if available).
- Daily learning target.
- Recommended first lesson.
- Skills to prioritize.
**CTA:** Build my learning plan.  
Include a note that the plan adapts as the learner practices.

#### A8. Notifications permission
Explain the value before invoking the OS permission prompt.  
Offer “Not now”. Never block onboarding if permission is declined.

#### A9. Microphone permission pre-prompt
Explain why voice access is needed and when the microphone is active.  
CTA: Continue to microphone permission.  
Provide a text-only learning alternative if denied.

### B. Authentication

#### B1. Sign in
Fields: email, password.  
Actions: Sign in, continue with supported identity provider, forgot password, create account.  
States: invalid credentials, rate limited, offline, server unavailable, loading.

#### B2. Create account
Fields: name, email, password, confirm password (if needed).  
Requirements: clear password policy, inline validation, consent links.  
Do not pre-check marketing consent.

#### B3. Email verification
Show masked email, resend timer, change email.  
Handle expired link and already verified states.

#### B4. Forgot password
Email input, confirmation state, resend option.  
Do not reveal whether an account exists; use privacy-preserving copy.

#### B5. Reset password
New password, confirmation, strength guidance, success state, return to sign-in.

#### B6. Social sign-in
Show only providers actually configured and supported.  
Handle cancellation, revoked permission, account collision, and provider outage.

#### B7. Session and account security
Include sign-out, session expiry, reauthentication for sensitive actions, and device/session management if supported by backend.

### C. Home and learning

#### C1. Home dashboard
Hierarchy:
1. Greeting + profile avatar + notification entry.
2. Current CEFR learning estimate and XP.
3. Daily goal progress.
4. Recommended next action.
5. Continue learning.
6. Skill shortcuts.
7. Recent activity / streak.

Primary CTA should be contextual: “Continue lesson”, “Start speaking”, or “Review mistakes”. Avoid showing too many competing cards.

#### C2. Learning path
Show a clear sequence of modules and lessons.  
States: locked, available, in progress, completed, recommended review.  
Explain why an item is locked and how to unlock it.

#### C3. Course catalog
Filters: skill, level, topic, duration, saved.  
Support search, sort, empty results, and reset filters.

#### C4. Course detail
Show title, outcome, CEFR range, estimated duration, skills covered, lesson count, prerequisites, and CTA.  
Avoid implying guaranteed fluency in a fixed time.

#### C5. Lesson overview
Show learning objective, estimated duration, content sections, vocabulary preview, and progress.  
CTA: Start lesson / Resume.

#### C6. Lesson content
Supported blocks:
- Explanation.
- Example dialogue.
- Vocabulary item.
- Grammar pattern.
- Audio sample.
- Short video.
- Comprehension question.
- Speaking prompt.
- Writing response.

Keep one learning objective per step. Provide previous/next, bookmark, report content, and progress.

#### C7. Vocabulary detail
Show word, part of speech, definition, example sentence, audio, pronunciation guide, related words, and save action.  
Allow translation support as an optional learner aid, not the only definition.

#### C8. Grammar lesson
Show pattern, use case, examples, common mistake, and short practice.  
Use progressive disclosure; do not put a full grammar chapter on one mobile screen.

#### C9. Listening lesson
Audio player, transcript availability, playback speed, replay segment, question set, and result.  
Transcript may be hidden during a listening test if assessment rules require it.

#### C10. Reading lesson
Readable article, adjustable text size, vocabulary selection, comprehension questions, and progress.  
Support accessible text selection.

#### C11. Writing lesson
Prompt, writing editor, word count, autosave state, submit, feedback, and revision.  
Show AI-generated suggestions separately from the learner's original text.

#### C12. Lesson completion
Show outcome, XP earned, skill practiced, one useful insight, and next recommended action.  
Celebrate proportionally; do not overwhelm with confetti.

### D. AI Tutor and AI voice

#### D1. AI Tutor landing
Show tutor identity, online/availability status if meaningful, suggested modes, recent conversations, and start conversation.  
Suggested modes: Free Talk, Roleplay, Pronunciation, Interview Practice, Travel English, Workplace English.

#### D2. Conversation setup
Choose:
- Topic or scenario.
- Difficulty / CEFR target.
- Conversation style (guided or free-flow).
- Voice and accent options, if supported.
- Correction preference: gentle, balanced, detailed.
- Session duration.

Use sensible defaults and allow users to start quickly.

#### D3. Text conversation
Elements: message list, speaker labels, suggested replies, text composer, voice entry, end session.  
AI responses should be concise and conversational.  
Support retry, report response, regenerate where appropriate, and conversation history.

#### D4. Voice session — ready
Show tutor avatar, selected scenario, audio device state, microphone status, and Start speaking CTA.  
Show a short privacy note.

#### D5. Voice session — active
Show:
- Clear recording indicator.
- Elapsed session time.
- Waveform / speaking indicator.
- Mute, pause, end controls.
- Connection quality / reconnect state.
- Live transcript (optional and user-controlled).

The user must always understand whether the microphone is actively capturing audio.

#### D6. Voice session — processing
Show “Reviewing your conversation…” with a cancellable state where technically safe.  
Do not imply that the AI is still listening after the session has ended.

#### D7. Voice session — results
Show:
- Conversation summary.
- Pronunciation observations.
- Fluency and grammar feedback.
- Useful vocabulary.
- One or two recommended improvements.
- Replay or transcript.
- Practice again / return Home.

Distinguish automated feedback from formal language certification.

#### D8. Roleplay
Show scenario context, role assigned to learner and tutor, objective, hints, and difficulty.  
Allow pause, restart, or exit with confirmation if progress may be lost.

#### D9. Pronunciation practice
Show target phrase, audio model, record action, playback, waveform, and intelligibility feedback.  
Avoid presenting an accent as inherently superior. Feedback should focus on clarity and comprehensibility.

#### D10. AI tutor error states
Handle microphone denied, audio route unavailable, network loss, provider timeout, session interrupted, unsupported locale, and usage quota reached.  
Always provide a recovery path or text alternative.

### E. Assessment

#### E1. Assessment center
Explain assessment types: placement, skill check, lesson quiz, periodic review.  
Show estimated duration, covered skills, and whether results affect the learning path.

#### E2. Assessment instructions
Explain format, timing, navigation, retake policy, and audio requirements.  
Do not start timed assessment until the learner explicitly confirms.

#### E3. Question screens
Support multiple choice, fill-in, matching, listening, reading, spoken response, and writing.  
Show question progress and remaining time only when timed.  
Prevent accidental loss of answers.

#### E4. Assessment pause / interruption
Save progress where allowed. Explain whether timer continues or pauses. Handle app backgrounding and network interruptions consistently.

#### E5. Assessment result
Show:
- Overall result.
- Skill breakdown.
- Provisional CEFR estimate where supported.
- Strengths.
- Improvement priorities.
- Recommended learning plan.
- Retake or continue action.

Clearly label estimates and explain limitations. Never claim official certification unless actually authorized.

#### E6. Answer review
Show question, learner answer, expected answer or rubric, explanation, and retry.  
For open-ended answers, provide rubric-based feedback and uncertainty where applicable.

### F. Subscription and billing

#### F1. Plan overview
Present Free and paid tiers only when those plans exist in the product configuration.  
Show price, billing interval, core benefits, usage limits, and renewal terms.

#### F2. Plan comparison
Compare meaningful limits:
- AI tutor minutes / usage allowance.
- Voice practice access.
- Learning content access.
- Assessment depth.
- Progress insights.
- Personalization features.
Avoid vague “unlimited” claims unless technically and contractually true.

#### F3. Checkout confirmation
Show selected plan, amount, currency, billing interval, tax disclosure where applicable, renewal terms, and payment method.  
Require explicit confirmation.

#### F4. Payment processing
Loading, success, pending, failed, cancelled, and duplicate-payment states.  
Never display success before provider confirmation.

#### F5. Subscription management
Show current plan, renewal date, billing source, invoices/receipts, upgrade/downgrade, cancel, restore purchase, and support entry as applicable.

#### F6. Cancellation
Explain what changes and when access ends. Offer pause only if supported.  
Use neutral language; do not use manipulative retention patterns.

#### F7. Usage and quota
Show current period usage, remaining allowance, reset date, and actions available after quota exhaustion.  
If usage is metered, make the unit understandable.

### G. Progress and profile

#### G1. Progress overview
Show learning time, completed lessons, streak, XP, estimated CEFR level, and skill progress.  
Provide weekly/monthly/all-time filters and explain the measurement period.

#### G2. Skill detail
Separate speaking, listening, reading, writing, vocabulary, grammar, and pronunciation where relevant.  
Show trend, evidence, and recommended next step.

#### G3. Learning history
Chronological sessions with date, type, duration, score/feedback, and resume/review action.

#### G4. Milestones
Show earned milestones and next achievable milestone.  
Keep gamification optional and avoid shame-based loss mechanics.

#### G5. Profile overview
Name, email, avatar, current learning goal, level estimate, plan status, and settings entry.

#### G6. Edit profile
Name, avatar, locale, learning goals, and optional personal preferences.  
Validate fields and show save state.

#### G7. Learning preferences
Daily goal, preferred content topics, target accent options, correction style, difficulty, and reminder schedule.

#### G8. Appearance
Theme selection: System, Light, Dark.  
Preview the selected theme and apply immediately.

#### G9. Language and accessibility
App language, learning language, subtitle preferences, text size behavior, reduced motion, captions, and audio preferences.

#### G10. Notifications
Granular controls for learning reminders, lesson recommendations, subscription notices, and product updates.  
Marketing notifications must be separate and opt-in.

#### G11. Privacy and data
Privacy policy, consent controls, data export/delete request, audio retention explanation, AI processing disclosure, and account deletion.  
Use explicit consent for any optional use of learner recordings beyond providing the requested feature.

#### G12. Help and support
FAQ, contact support, report a content issue, report AI feedback, terms, privacy, and app version.

#### G13. Sign out / delete account
Sign out requires a simple confirmation. Account deletion requires clear consequences, reauthentication where appropriate, and a deliberate confirmation flow.

---

## 9. Light and dark theme behavior by component

| Component | Light mode | Dark mode |
|---|---|---|
| Main background | Warm ivory | Deep ink |
| Card | White | Charcoal-violet |
| Primary CTA | Iris violet | Soft luminous violet |
| Secondary CTA | Pale violet | Deep violet surface |
| Main text | Deep ink | Near-white |
| Divider | Light lavender-grey | Muted indigo-grey |
| Input | White with subtle border | Elevated dark surface |
| Progress | Violet gradient | Brighter violet gradient |
| Error | Deep red text + pale red surface | Soft red text + dark red surface |
| Modal | White with shadow | Elevated dark surface with border |

Dark mode must not simply invert colors. Recheck chart legibility, disabled states, input borders, tutor artwork, and illustration contrast independently.

---

## 10. Interaction states and UX rules

Every interactive component must define:
- Default.
- Pressed.
- Focused.
- Selected.
- Disabled.
- Loading.
- Success.
- Error.
- Empty (where applicable).

### 10.1 Form behavior
- Validate required fields on submit or after blur.
- Preserve valid fields after recoverable server errors.
- Keep error text adjacent to the field.
- Do not rely only on red borders.
- Use appropriate keyboard types and submit actions.

### 10.2 Network behavior
- Show a non-blocking offline banner when possible.
- Cache lesson content only where licensing and privacy permit.
- Retry idempotent requests safely.
- Avoid duplicate payment or assessment submission.
- Show timestamps for stale cached data.

### 10.3 AI behavior
- Distinguish AI-generated suggestions from verified facts.
- Provide “Why this feedback?” for significant corrections.
- Allow learners to flag inappropriate or incorrect feedback.
- Do not silently overwrite learner writing.
- Provide graceful fallback when AI is unavailable.

### 10.4 Empty states
Each empty state must explain:
1. What is empty.
2. Why it may be empty.
3. The next useful action.

Examples:
- No history: “Your practice sessions will appear here.”
- No saved words: “Save useful words during lessons to build your vocabulary list.”
- No connection: “We couldn't connect. Check your connection and try again.”

---

## 11. Accessibility and internationalization

Target WCAG 2.2 AA principles for mobile interfaces.

Checklist:
- Text contrast at least 4.5:1 for normal text and 3:1 for large text, subject to applicable WCAG criteria.
- Touch targets at least 44 × 44 dp; prefer 48 × 48 dp.
- Screen-reader labels for icon-only controls.
- Logical reading and focus order.
- Dynamic type / font scaling.
- Captions and transcripts for audio/video learning material.
- Visual recording indicator and accessible status announcements.
- Reduced-motion support.
- Do not encode meaning with color alone.
- Test with VoiceOver and TalkBack.

Localization:
- No hard-coded UI strings in components.
- Use ICU-compatible pluralization and interpolation.
- Support longer strings and text expansion.
- Format dates, numbers, currency, and time using locale-aware APIs.
- Keep English learning examples distinct from app UI locale.
- Plan for RTL layout even if the initial release is LTR.

---

## 12. React Native implementation guidance

### 12.1 Suggested structure

```text
src/
  app/
    navigation/
    providers/
    theme/
  design-system/
    tokens/
      colors.ts
      typography.ts
      spacing.ts
      radius.ts
      shadows.ts
    components/
      Button/
      TextField/
      Card/
      Chip/
      Progress/
      Avatar/
      AudioPlayer/
      Waveform/
      BottomSheet/
      Dialog/
      Toast/
      Skeleton/
  features/
    onboarding/
    auth/
    home/
    learning/
    tutor/
    voice/
    assessment/
    subscription/
    progress/
    profile/
  shared/
    hooks/
    services/
    types/
    utils/
  localization/
  assets/
```

### 12.2 Engineering rules
- Use TypeScript strict mode.
- Use semantic theme tokens; no hard-coded color values in feature screens.
- Keep design-system components independent of business logic.
- Use a single source of truth for theme and typography.
- Keep navigation routes typed.
- Use feature-level components for domain-specific UI.
- Use safe-area and keyboard-aware layouts.
- Avoid oversized screen components; split by responsibility.
- Keep analytics events and accessibility labels consistent.
- Use platform-specific behavior only where necessary.

### 12.3 Suggested component API

```tsx
<Button
  variant="primary"
  size="large"
  loading={isSubmitting}
  disabled={!isValid}
  onPress={handleSubmit}
>
  Continue
</Button>

<TextField
  label="Email address"
  value={email}
  onChangeText={setEmail}
  keyboardType="email-address"
  autoCapitalize="none"
  error={emailError}
/>

<ProgressBar
  value={0.72}
  label="Daily learning goal"
  accessibilityLabel="Daily learning goal, 72 percent complete"
/>
```

The examples are illustrative contracts; implementation should align with the chosen component and navigation libraries.

---

## 13. Content and data presentation standards

### 13.1 CEFR
Use CEFR labels consistently: Pre-A1, A1, A2, B1, B2, C1, C2.  
Show “estimated level” or “learning level” unless the assessment is formally validated for certification.

### 13.2 Scores
- Always show score scale (e.g. 85/100).
- Explain the metric and assessment date.
- Avoid false precision.
- Provide a textual summary alongside charts.

### 13.3 Charts
- Use accessible labels and summaries.
- Do not rely on color-only series differentiation.
- Provide weekly/monthly context.
- Ensure dark-theme gridlines and labels remain legible.

### 13.4 Learning copy
Use actionable feedback:
- What the learner did well.
- What can improve.
- One concrete example.
- One next action.

---

## 14. Analytics and product instrumentation

Track UI events without collecting unnecessary sensitive content.

Suggested events:
- `onboarding_started`
- `onboarding_completed`
- `auth_signup_completed`
- `auth_login_completed`
- `learning_plan_created`
- `lesson_started`
- `lesson_completed`
- `tutor_session_started`
- `voice_recording_started`
- `voice_session_completed`
- `assessment_started`
- `assessment_completed`
- `subscription_viewed`
- `checkout_started`
- `subscription_activated`
- `theme_changed`
- `accessibility_preference_changed`

Do not put raw conversation transcripts, passwords, payment details, or raw voice recordings into analytics event payloads.

---

## 15. QA and design acceptance criteria

### 15.1 Visual QA
- Verify every screen in light and dark mode.
- Test compact and large phone sizes.
- Check safe areas, keyboard, bottom sheets, and scroll behavior.
- Verify loading, empty, error, disabled, and success states.
- Check long names, long lesson titles, and translated strings.
- Confirm no text clipping or horizontal overflow.

### 15.2 Functional QA
- All primary and secondary actions work.
- Forms validate correctly.
- Navigation preserves expected state.
- Theme changes apply immediately and persist.
- Audio permissions and recording states are accurate.
- Network interruption has a recoverable path.
- Payment UI reflects confirmed backend/provider status only.
- Assessment progress and submission are not duplicated.

### 15.3 Accessibility QA
- VoiceOver and TalkBack traversal.
- Dynamic text scaling.
- Contrast and focus visibility.
- Touch target sizing.
- Reduced motion.
- Captions/transcripts and recording announcements.

### 15.4 Definition of Done
A screen is complete only when:
1. Light and dark variants are implemented.
2. All defined states are handled.
3. Accessibility labels and reading order are verified.
4. Responsive layouts are tested on supported device sizes.
5. Localization constraints are respected.
6. Visual regression checks pass.
7. Analytics events are reviewed for data minimization.
8. Design and engineering review is approved.

---

## 16. Deliverable inventory for design handoff

The Figma or equivalent design file should contain:
- Brand foundation and logo variants.
- Color, typography, spacing, radius, elevation, and motion tokens.
- Light and dark foundations.
- Component library with all states.
- Navigation and information architecture.
- Screen flows for onboarding, authentication, learning, AI tutor, voice, assessment, subscription, progress, and profile.
- Empty, loading, error, offline, and success states.
- Accessibility annotations.
- Responsive behavior notes.
- Exportable assets and naming conventions.
- Version history and change log.

### Suggested Figma page structure
1. `00 — Cover & Readme`
2. `01 — Brand Identity`
3. `02 — Foundations`
4. `03 — Components`
5. `04 — Navigation & Flows`
6. `05 — Onboarding & Auth`
7. `06 — Home & Learning`
8. `07 — AI Tutor & Voice`
9. `08 — Assessment`
10. `09 — Subscription`
11. `10 — Progress & Profile`
12. `11 — Dark Mode`
13. `12 — Empty, Error & Edge States`
14. `13 — Prototype`
15. `14 — Handoff & QA`

---

## 17. Recommended delivery phases

**Phase 1 — Foundations**
- Finalize brand mark and wordmark.
- Build tokens and theme architecture.
- Build buttons, inputs, cards, chips, progress, navigation, and feedback components.

**Phase 2 — Core learning journey**
- Welcome and onboarding.
- Authentication.
- Home dashboard.
- Learning path, course, lesson, and completion.

**Phase 3 — AI differentiators**
- Tutor landing and conversation.
- Voice ready, active, processing, and result.
- Pronunciation and roleplay.

**Phase 4 — Measurement and monetization**
- Assessment flows.
- Progress dashboard.
- Subscription, checkout, and management.

**Phase 5 — Profile and quality**
- Profile, preferences, privacy, accessibility.
- Full light/dark QA.
- Localization and device-size QA.
- Accessibility and regression review.

---

## 18. Final product design decisions

1. LERIVO uses a premium modern visual language with restrained violet as its signature.
2. Light theme uses warm ivory and white surfaces; dark theme uses deep ink and tonal surfaces.
3. Inter is the recommended primary UI typeface.
4. Bottom navigation has five destinations: Home, Learn, AI Tutor, Progress, Profile.
5. Voice practice is an immersive flow with clear microphone and connection states.
6. AI feedback must be constructive, explainable, and distinct from formal certification.
7. Theme preference defaults to System and can be overridden in Profile.
8. The design system is token-driven and implemented as reusable React Native components.
9. All screens require loading, empty, error, and success states where relevant.
10. LERIVO remains a candidate brand until legal and marketplace checks are completed.

**End of document.**
