// B1–B7 Authentication. API mode talks to the real auth endpoints
// (docs/bmad/04 §3): register/login/refresh/logout, email verification,
// password reset, session list/revoke. The local account store below is
// used ONLY in the explicit demo build (EXPO_PUBLIC_DEMO_MODE=1).
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { Pressable } from '../components/pressable';
import {
  AppText, Banner, BottomSheet, Button, Card, Dialog, Field, HeroCard, ListRow, LoadingList, LogoMark,
  IconTile, Illustration, Page, ProgressBar, ScreenHeader, SwitchRow,
} from '../components/ui';
import { useApp, useAsync, useStrings } from '../state/AppContext';
import { emailError, formatDateTime, passwordError, passwordStrength, ScreenProps } from './shared';
import { DEMO_MODE, repository } from '../data/index';
import { AuthSession, LegalDocument, authApi, errorMessage, fieldErrors, legalApi, userApi } from '../data/api';
import { RepositoryError } from '../data/repository';
import { capProfileNameInput, dateOfBirthError, isDraftLegalVersion, isoFromDobParts, parseRegisterDraft, serializeRegisterDraft, trialBannerBodyWithPrice } from '../domain/format';
import { clearDraft, readDraftSync, registerDraftKey, writeDraft } from '../data/localDrafts';
import { t, tPhrase } from '../i18n/strings';

/** Session awaiting email verification (register/login response). */
let pendingSession: AuthSession | null = null;
const formatWhen = (value: string) => formatDateTime(value) || value;

interface DemoAccount { name: string; password: string; verified: boolean }
const accounts = new Map<string, DemoAccount>([
  ['alex@example.com', { name: 'Alex Morgan', password: 'lerivo123', verified: true }],
]);
let pendingCode = '';
const newCode = () => { pendingCode = String(Math.floor(100000 + Math.random() * 900000)); return pendingCode; };
const maskEmail = (email: string) => {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}•••@${domain ?? ''}`;
};

function AuthShell({ title, subtitle, onBack, children, footer }: React.PropsWithChildren<{
  title: string; subtitle: string; onBack: () => void; footer?: React.ReactNode;
}>) {
  return (
    <Page footer={footer}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <LogoMark size={42} wordmark />
        <Illustration variant="welcome" width={84} height={60} radius={20} />
      </View>
      <ScreenHeader title={title} subtitle={subtitle} onBack={onBack} />
      {children}
    </Page>
  );
}

export function SignInScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  const [email, setEmail] = useState(DEMO_MODE ? 'alex@example.com' : '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [lockSeconds, setLockSeconds] = useState(0);
  useEffect(() => {
    if (lockSeconds <= 0) return;
    const id = setInterval(() => setLockSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [lockSeconds > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () => {
    const next = { email: emailError(email), password: password ? undefined : t('enterYourPassword') };
    setErrors(next);
    if (next.email || next.password) return;
    if (DEMO_MODE && state.offline) { setErrors({ form: t('youAreOfflineReconnectAndTryAgain') }); return; }
    setLoading(true);
    if (!DEMO_MODE) {
      void (async () => {
        try {
          const session = await authApi.login(email.trim().toLowerCase(), password);
          if (session.verificationRequired && !session.emailVerified) {
            pendingSession = session;
            nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() });
            return;
          }
          await actions.completeSignIn(session);
          actions.showToast(t('welcomeBackEBCE', { v0: session.user.name.split(' ')[0] }));
          nav.enterApp();
        } catch (e) {
          if (e instanceof RepositoryError && e.code === 'EMAIL_NOT_VERIFIED') {
            nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() });
            return;
          }
          const retryAfter = e instanceof RepositoryError ? e.details?.retryAfterSeconds : undefined;
          if (typeof retryAfter === 'number') setLockSeconds(retryAfter);
          setErrors({ form: errorMessage(e, t('signInFailedPleaseTryAgain')) });
        } finally { setLoading(false); }
      })();
      return;
    }
    setTimeout(() => {
      setLoading(false);
      const account = accounts.get(email.trim().toLowerCase());
      if (!account || account.password !== password) {
        const count = attempts + 1;
        setAttempts(count);
        if (count >= 3) { setLockSeconds(30); setAttempts(0); setErrors({ form: t('tooManyAttemptsWait30SecondsBefore') }); }
        else setErrors({ form: t('emailOrPasswordDoesNotMatchOur') });
        return;
      }
      if (!account.verified) { newCode(); nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() }); return; }
      actions.signIn(email.trim().toLowerCase(), account.name);
      actions.showToast(t('welcomeBackEBCE', { v0: account.name.split(' ')[0] }));
      nav.enterApp();
    }, 650);
  };

  return (
    <AuthShell title={t('welcomeBack')} subtitle={t('signInToContinueYourLearningPlan')} onBack={nav.goBack}
      footer={(
        <>
          <Button title={lockSeconds > 0 ? t('tryAgainInS', { v0: lockSeconds }) : t('signIn')} loading={loading}
            disabled={lockSeconds > 0} onPress={submit} />
          <Button title={t('createAnAccount')} variant="tertiary" onPress={() => nav.navigate({ name: 'CreateAccount' })} />
        </>
      )}>
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        <Illustration variant="welcome" width={76} height={60} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyMedium">{t('yourStreakIsWaiting')}</AppText>
          <AppText variant="caption" color="secondary">{t('signInAndPickUpTodayS')}</AppText>
        </View>
      </Card>
      {errors.form ? <Banner tone="danger" icon="alert-circle-outline" title={t('signInProblem')} body={errors.form} /> : null}
      <Field label={t('emailAddress')} value={email} onChangeText={setEmail} error={errors.email}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com"
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('passwordLabel')} value={password} onChangeText={setPassword} error={errors.password}
        secure autoComplete="password" placeholder={t('yourPassword')}
        returnKeyType="go" onSubmitEditing={submit} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title={t('forgotPassword')} variant="tertiary" size="small" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'ForgotPassword' })} />
        <Button title={t('googleAppleSignIn')} variant="tertiary" size="small" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'SocialSignIn' })} />
      </View>
      {DEMO_MODE ? (
        <Banner tone="info" title={t('previewAccount')}
          body={t('useAlexExampleComWithPasswordLerivo123')} />
      ) : (
        <Banner tone="info" title={t('yourLERIVOAccount')}
          body={t('signInWithTheEmailAndPassword')} />
      )}
    </AuthShell>
  );
}


/** Legal reader for the auth phase: terms/privacy are public
 *  (GET /v1/legal/{doc}, no sign-in), so they open in a sheet over
 *  the half-filled form instead of navigating away and losing it.
 *  Draft versions (0.3-draft) show the draft banner here too. */
function LegalSheet({ doc, onClose }: {
  doc: 'terms' | 'privacy' | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<LegalDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!doc || DEMO_MODE) return undefined;
    let live = true;
    setLoading(true); setFailed(false); setData(null);
    legalApi.get(doc)
      .then((d) => { if (live) setData(d); })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [doc, attempt]);
  const title = doc === 'privacy' ? t('legalPrivacyLink') : t('legalTermsLink');
  return (
    <BottomSheet visible={doc !== null} title={data?.title ?? title} onClose={onClose}>
      {DEMO_MODE ? (
        <ScrollView style={{ maxHeight: 420 }}>
          <AppText variant="bodyLarge">
            {doc === 'privacy'
              ? t('lERIVOPreviewPrivacyNoteInThisPreview')
              : t('lERIVOPreviewTermsInThisPreviewNo')}
          </AppText>
        </ScrollView>
      ) : loading ? <LoadingList count={2} />
        : failed ? (
          <View style={{ gap: 10 }}>
            <AppText color="secondary">{t('legalLoadFailed')}</AppText>
            <Button title={t('retry')} variant="secondary" size="medium"
              onPress={() => setAttempt((n) => n + 1)} />
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 420 }}>
            <View style={{ gap: 10 }}>
              {isDraftLegalVersion(data?.version) ? (
                <Banner tone="warning" icon="document-text-outline" title={t('draftDocument')}
                  body={t('thisTextIsAWorkingDraftAnd')} />
              ) : null}
              <AppText variant="bodyLarge">{data?.body}</AppText>
              {data?.version || data?.updatedAt ? (
                <AppText variant="caption" color="tertiary">
                  {data.version ? t('version', { v0: data.version }) : ''}
                  {data.updatedAt ? t('updated', { v0: formatWhen(data.updatedAt) }) : ''}
                </AppText>
              ) : null}
            </View>
          </ScrollView>
        )}
    </BottomSheet>
  );
}

export function CreateAccountScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  // Harga Premium bulanan sesudah trial dari data plan (doc 83);
  // belum termuat/gagal -> banner tanpa kalimat harga, bukan hardcode.
  const plans = useAsync(() => repository.listPlans(), []);
  // Doc 75 (72 P1-9): day/month/year in Indonesian order, never raw
  // YYYY-MM-DD typing. The API still receives strict ISO.
  const [dobDay, setDobDay] = useState('');
  const [dobMonth, setDobMonth] = useState('');
  const [dobYear, setDobYear] = useState('');
  const dobMonthRef = useRef<TextInput>(null);
  const dobYearRef = useRef<TextInput>(null);
  const dateOfBirth = isoFromDobParts(dobDay, dobMonth, dobYear);
  const onDobDay = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    // Pasting a full date (2008-05-17 or 17/05/2008) fills all parts.
    if (digits.length >= 8) {
      const iso = digits.slice(0, 4) > '1900' && digits.slice(0, 4) < '2100'
        ? { y: digits.slice(0, 4), m: digits.slice(4, 6), d: digits.slice(6, 8) }
        : { d: digits.slice(0, 2), m: digits.slice(2, 4), y: digits.slice(4, 8) };
      setDobDay(iso.d); setDobMonth(iso.m); setDobYear(iso.y);
      return;
    }
    setDobDay(digits.slice(0, 2));
    if (digits.length >= 2) dobMonthRef.current?.focus();
  };
  const onDobMonth = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setDobMonth(digits);
    if (digits.length >= 2) dobYearRef.current?.focus();
  };
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  // QA29 S6: name/email survive a refresh (password never stored).
  const [draft] = useState(() => parseRegisterDraft(readDraftSync(registerDraftKey)));
  const [name, setName] = useState(draft?.name ?? '');
  const [email, setEmail] = useState(draft?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [marketing, setMarketing] = useState(draft?.marketing ?? false);
  useEffect(() => {
    if (name || email) writeDraft(registerDraftKey, serializeRegisterDraft({ name, email, marketing }));
  }, [name, email, marketing]);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [loading, setLoading] = useState(false);
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | null>(null);
  const strength = passwordStrength(password);

  const submit = () => {
    const next: Record<string, string | undefined> = {
      name: name.trim().length < 2 ? t('enterYourName') : undefined,
      email: emailError(email),
      password: passwordError(password),
      confirm: confirm !== password ? t('passwordsDoNotMatch') : undefined,
      dateOfBirth: dateOfBirthError(dateOfBirth),
      age: ageConfirmed ? undefined : t('confirmYouAre16OrOlderTo'),
      form: DEMO_MODE && accounts.has(email.trim().toLowerCase()) ? t('anAccountWithThisEmailAlreadyExists') : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    if (DEMO_MODE && state.offline) { setErrors({ form: t('youAreOfflineYourEntriesAreKept') }); return; }
    setLoading(true);
    if (!DEMO_MODE) {
      void (async () => {
        try {
          const session = await authApi.register(name.trim(), email.trim().toLowerCase(), password, dateOfBirth.trim());
          clearDraft(registerDraftKey);
          pendingSession = session;
          if (marketing) {
            // Recorded consent, not just a preference (audit B2).
            // QA32 S1: failure is surfaced and the toggle state
            // stays OFF — an opt-in is never silently lost or faked.
            try {
              await userApi.recordConsent('marketing', true);
              actions.setPrivacy({ marketingConsent: true });
            } catch (e) {
              actions.setPrivacy({ marketingConsent: false });
              actions.showToast(
                t('accountCreatedButYourProductUpdatesOpt', { v0: errorMessage(e) }),
                'error',
              );
            }
          }
          if (!session.verificationRequired || session.emailVerified) {
            await actions.completeSignIn(session);
            actions.showToast(session.emailVerified
              ? t('welcomeToLERIVO')
              : t('welcomeToLERIVOEmailVerificationIsNot'));
            nav.enterApp();
          } else {
            nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() });
          }
        } catch (e) {
          setErrors({ ...fieldErrors(e), form: errorMessage(e, t('couldNotCreateYourAccount')) });
        } finally { setLoading(false); }
      })();
      return;
    }
    setTimeout(() => {
      setLoading(false);
      clearDraft(registerDraftKey);
      accounts.set(email.trim().toLowerCase(), { name: name.trim(), password, verified: false });
      actions.setPrivacy({ marketingConsent: marketing });
      newCode();
      nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() });
    }, 650);
  };

  return (
    <AuthShell title={t('createAccount')} subtitle={t('yourPlanProgressAndTutorStayIn')} onBack={nav.goBack}
      footer={<Button title={t('createAccountButton')} loading={loading} onPress={submit} />}>
      {errors.form ? <Banner tone="danger" icon="alert-circle-outline" title={t('couldNotCreateAccount')} body={errors.form} /> : null}
      <Banner tone="success" icon="ribbon-outline" title={t('welcomeTrialTitle')}
        body={trialBannerBodyWithPrice(t('createTrialNote'), plans.data)} />
      {state.onboardingRestored && state.onboarding.completed ? (
        <Banner tone="info" icon="refresh-outline" title={t('yourPlanWasRestored')}
          body={t('yourOnboardingAnswersSurvivedTheRefreshAnd')} />
      ) : state.onboardingRestored ? (
        <Banner tone="warning" icon="alert-circle-outline" title={t('onboardingNotFinished')}
          body={t('someOnboardingAnswersWereRestoredButThe')}
          actionLabel={t('finishOnboarding')} onAction={() => nav.navigate({ name: 'OnboardingGoal' })} />
      ) : null}
      <Field label={t('fullName')} value={name} onChangeText={(v) => setName(capProfileNameInput(v))} error={errors.name} autoComplete="name" placeholder={t('yourName')}
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('emailAddress')} value={email} onChangeText={setEmail} error={errors.email}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com"
        returnKeyType="go" onSubmitEditing={submit} />
      <View style={{ gap: 8 }}>
        <AppText variant="bodyMedium" color="secondary">{t('dateOfBirth')}</AppText>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label={t('dobDay')} value={dobDay} onChangeText={onDobDay}
              accessibilityLabel={`${t('dateOfBirth')} — ${t('dobDay')}`}
              keyboardType="number-pad" autoComplete="birthdate-day" placeholder="17"
              maxLength={10} returnKeyType="next" style={{ textAlign: 'center' }} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('dobMonth')} value={dobMonth} onChangeText={onDobMonth}
              inputRef={dobMonthRef}
              accessibilityLabel={`${t('dateOfBirth')} — ${t('dobMonth')}`}
              keyboardType="number-pad" autoComplete="birthdate-month" placeholder="05"
              maxLength={2} returnKeyType="next" style={{ textAlign: 'center' }} />
          </View>
          <View style={{ flex: 1.4 }}>
            <Field label={t('dobYear')} value={dobYear}
              onChangeText={(v) => setDobYear(v.replace(/\D/g, '').slice(0, 4))}
              inputRef={dobYearRef}
              accessibilityLabel={`${t('dateOfBirth')} — ${t('dobYear')}`}
              keyboardType="number-pad" autoComplete="birthdate-year" placeholder="2008"
              maxLength={4} returnKeyType="go" onSubmitEditing={submit}
              style={{ textAlign: 'center' }} />
          </View>
        </View>
        {errors.dateOfBirth
          ? <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">{errors.dateOfBirth}</AppText>
          : <AppText variant="caption" color="tertiary">{t('usedOnlyToCheckYouAre16')}</AppText>}
      </View>
      <Field label={t('passwordLabel')} value={password} onChangeText={setPassword} error={errors.password}
        secure autoComplete="new-password" placeholder={t('atLeast10Characters')}
        returnKeyType="go" onSubmitEditing={submit} />
      {password ? (
        <View style={{ gap: 6 }}>
          <ProgressBar value={strength.value} label={t('passwordStrength', { v0: strength.label })} />
          <AppText variant="caption" color="secondary">{t('passwordStrength677C')} {strength.label}</AppText>
        </View>
      ) : null}
      <Field label={t('confirmPassword')} value={confirm} onChangeText={setConfirm} error={errors.confirm}
        secure autoComplete="new-password" placeholder={t('repeatYourPassword')}
        returnKeyType="go" onSubmitEditing={submit} />
      <SwitchRow title={t('ageAttestation')} subtitle={errors.age ?? t('requiredAccountsUnder16CannotBeCreated')}
        value={ageConfirmed} onValueChange={setAgeConfirmed} />
      <SwitchRow title={t('productUpdatesEmailPush')} subtitle={t('optionalMarketingOffUnlessYouTurnIt')}
        value={marketing} onValueChange={setMarketing} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="welcome" width={92} height={86} radius={18} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="bodyMedium">{t('yourPlanTravelsWithYou')}</AppText>
          <AppText variant="caption" color="secondary">{t('streakXPSavedWordsAndTutorHistory')}</AppText>
        </View>
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
        <AppText variant="caption" color="secondary">{t('legalAgreePrefix')} </AppText>
        <Pressable onPress={() => setLegalDoc('terms')} accessibilityRole="button"
          accessibilityLabel={t('legalTermsLink')} hitSlop={8}
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1, minHeight: 32, justifyContent: 'center' })}>
          <AppText variant="caption" color="primary" style={{ fontWeight: '700', textDecorationLine: 'underline' }}>
            {t('legalTermsLink')}
          </AppText>
        </Pressable>
        <AppText variant="caption" color="secondary"> {t('legalAgreeAnd')} </AppText>
        <Pressable onPress={() => setLegalDoc('privacy')} accessibilityRole="button"
          accessibilityLabel={t('legalPrivacyLink')} hitSlop={8}
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1, minHeight: 32, justifyContent: 'center' })}>
          <AppText variant="caption" color="primary" style={{ fontWeight: '700', textDecorationLine: 'underline' }}>
            {t('legalPrivacyLink')}
          </AppText>
        </Pressable>
        <AppText variant="caption" color="secondary">{t('legalAgreeSuffix')}</AppText>
      </View>
      <LegalSheet doc={legalDoc} onClose={() => setLegalDoc(null)} />
      <Button title={t('iAlreadyHaveAnAccount')} variant="tertiary" size="small"
        onPress={() => nav.navigate({ name: 'SignIn' })} />
    </AuthShell>
  );
}

export function VerifyEmailScreen({ nav, email }: ScreenProps & { email: string }) {
  const { actions } = useApp();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [seconds, setSeconds] = useState(DEMO_MODE ? 30 : 60);
  const [sentCode, setSentCode] = useState(DEMO_MODE ? (pendingCode || newCode()) : '');
  const [verifying, setVerifying] = useState(false);
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState(email);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [seconds > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const verify = () => {
    if (!DEMO_MODE) {
      setVerifying(true); setError(undefined);
      void (async () => {
        try {
          // M3: after a refresh pendingSession is gone but the
          // refresh token survives — restore before verifying so
          // the access token exists, then adopt that session.
          if (!pendingSession) pendingSession = await authApi.restore().catch(() => null);
          await authApi.verifyEmail(code.trim());
          if (!pendingSession) {
            setError(t('emailVerifiedSignInAgainToContinue'));
            return;
          }
          await actions.completeSignIn({ ...pendingSession, emailVerified: true });
          pendingSession = null;
          actions.showToast(t('emailVerifiedWelcomeToLERIVO'));
          nav.enterApp();
        } catch (e) {
          setError(errorMessage(e, t('thatCodeCouldNotBeVerifiedRequest')));
        } finally { setVerifying(false); }
      })();
      return;
    }
    if (code.trim() !== sentCode) { setError(t('thatCodeDoesNotMatchCheckThe')); return; }
    const account = accounts.get(email);
    if (account) { account.verified = true; actions.signIn(email, account.name); }
    else actions.signIn(email);
    actions.showToast(t('emailVerifiedWelcomeToLERIVO'));
    nav.enterApp();
  };

  return (
    <AuthShell title={t('verifyYourEmail')} subtitle={t('enterThe6DigitCodeFor', { v0: maskEmail(email) })} onBack={nav.goBack}
      footer={<Button title={t('verifyAndContinue')} loading={verifying} disabled={code.trim().length !== 6} onPress={verify} />}>
      {DEMO_MODE ? (
        <>
          <Banner tone="info" title={t('previewOnly6CEE')}
            body={t('noEmailExistsInThisPreviewSo')} />
          <Button title={t('fillDemoCode')} variant="secondary" size="medium"
            onPress={() => { setCode(sentCode); setError(undefined); }} />
        </>
      ) : (
        <Banner tone="info" title={t('checkYourInbox')}
          body={t('enterThe6DigitCodeWeEmailed')} />
      )}
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }} accessibilityElementsHidden>
        {[0,1,2,3,4,5].map((i) => (
          <View key={i} style={{
            width: 14, height: 14, borderRadius: 7,
            backgroundColor: code[i] ? '#7C3AED' : 'rgba(139,124,246,0.3)',
          }} />
        ))}
      </View>
      <Field label={t('verificationCode')} value={code} onChangeText={setCode} error={error}
        keyboardType="number-pad" maxLength={6} placeholder={t('copy6DigitCode')}
        autoComplete="one-time-code" textContentType="oneTimeCode"
        returnKeyType="go" onSubmitEditing={verify} />
      <Button title={seconds > 0 ? t('resendCodeInS', { v0: seconds }) : t('resendCode')} variant="secondary"
        disabled={seconds > 0}
        onPress={() => {
          if (!DEMO_MODE) {
            (pendingSession ? Promise.resolve() : authApi.restore().then((s) => { pendingSession = s; }).catch(() => undefined))
              .then(() => authApi.resendVerification())
              .then(() => { setSeconds(60); setError(undefined); actions.showToast(t('aNewCodeWasSent'), 'info'); })
              .catch((e) => setError(errorMessage(e, t('couldNotResendTheCode'))));
            return;
          }
          setSentCode(newCode()); setSeconds(30); setError(undefined); actions.showToast(t('aNewCodeWasGenerated'), 'info');
        }} />
      {changing ? (
        <Card>
          <Field label={t('newEmailAddress')} value={newEmail} onChangeText={setNewEmail}
            keyboardType="email-address" autoCapitalize="none" error={emailError(newEmail)} />
          <Button title={t('useThisEmail')} size="medium" disabled={!!emailError(newEmail)}
            onPress={() => {
              if (!DEMO_MODE) {
                // Contract 04 has no change-email endpoint yet.
                setError(t('changingEmailBeforeVerificationIsNotAvailable'));
                setChanging(false);
                return;
              }
              nav.replace({ name: 'VerifyEmail', email: newEmail.trim().toLowerCase() }); setChanging(false);
            }} />
        </Card>
      ) : (
        <Button title={t('changeEmail')} variant="tertiary" size="small" onPress={() => setChanging(true)} />
      )}
      <AppText variant="caption" color="tertiary">{t('expiredOrAlreadyVerifiedRequestANew')}</AppText>
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={104} height={96} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="bodyMedium">{t('almostThere')}</AppText>
          <AppText variant="caption" color="secondary">
            {t('codesExpireQuicklyForYourSafetyCheck')} </AppText>
        </View>
      </Card>
    </AuthShell>
  );
}

export function ForgotPasswordScreen({ nav }: ScreenProps) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [sent, setSent] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const submit = () => {
    const e = emailError(email);
    setError(e);
    if (e) return;
    setLoading(true);
    if (!DEMO_MODE) {
      authApi.forgotPassword(email.trim().toLowerCase())
        .then(() => setSent(true))
        .catch((e) => {
          if (e instanceof RepositoryError && e.code === 'EMAIL_NOT_CONFIGURED') {
            // No SMTP yet: no email was sent. The operator issues a
            // manual code; the reset screen accepts email + code.
            setNotConfigured(true);
          } else {
            setError(errorMessage(e, t('couldNotSendResetInstructions')));
          }
        })
        .finally(() => setLoading(false));
      return;
    }
    setTimeout(() => { setLoading(false); newCode(); setSent(true); }, 600);
  };
  return (
    <AuthShell title={t('forgotPassword98F1')} subtitle={t('weWillHelpYouSetANew')} onBack={nav.goBack}
      footer={sent || notConfigured ? (
        <Button title={t('enterResetCode')} onPress={() => nav.navigate({ name: 'ResetPassword', email: email.trim().toLowerCase() })} />
      ) : <Button title={DEMO_MODE ? t('sendResetInstructions') : t('requestARecoveryCode')} loading={loading} onPress={submit} />}>
      {notConfigured ? (
        <>
          <Banner tone="warning" icon="mail-outline" title={t('emailDeliveryIsNotSetUpYet')}
            body={t('noResetEmailWasSentAskThe')} />
        </>
      ) : sent ? (
        <>
          <Banner tone="success" icon="mail-outline" title={t('checkYourInbox')}
            body={DEMO_MODE ? t('ifAnAccountExistsForThatEmail') : t('ifAnAccountExistsForThatEmailFA0F')} />
          <Button title={t('resendInstructions')} variant="secondary" onPress={() => {
            if (DEMO_MODE) { newCode(); return; }
            authApi.forgotPassword(email.trim().toLowerCase()).catch(() => undefined);
          }} />
        </>
      ) : (
        <>
        <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="cloud" width={92} height={68} radius={20} bubble={t('noWorries')} />
          <AppText color="secondary" style={{ flex: 1 }}>{t('itHappensToEveryoneWeWillGet')}</AppText>
        </Card>
        <Field label={t('emailAddress')} value={email} onChangeText={setEmail} error={error}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com"
          hint={t('forPrivacyWeDoNotConfirmWhether')}
          returnKeyType="send" onSubmitEditing={submit} />
        <Card>
          <AppText variant="h4">{t('howResettingWorks')}</AppText>
          {([
            ['mail-outline', t('weEmailA6DigitCodeIf')],
            ['key-outline', t('youChooseANewPasswordWithThat')],
            ['flame-outline', t('yourStreakXPAndSavedWordsStay50F9')],
          ] as const).map(([icon, text], i) => (
            <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <IconTile icon={icon} size={44} toneKey={text} />
              <AppText color="secondary" style={{ flex: 1 }}>{i + 1}. {text}</AppText>
            </View>
          ))}
        </Card>
        </>
      )}
    </AuthShell>
  );
}

export function ResetPasswordScreen({ nav, email }: ScreenProps & { email: string }) {
  const { actions } = useApp();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [done, setDone] = useState(false);
  const strength = passwordStrength(password);
  const [resetting, setResetting] = useState(false);
  const submit = () => {
    if (!DEMO_MODE) {
      const next: Record<string, string | undefined> = {
        code: code.trim() ? undefined : t('enterTheResetCodeFromYourEmail'),
        password: passwordError(password),
        confirm: confirm !== password ? t('passwordsDoNotMatch') : undefined,
      };
      setErrors(next);
      if (Object.values(next).some(Boolean)) return;
      setResetting(true);
      authApi.resetPassword(email, code.trim(), password)
        .then(() => { setDone(true); actions.showToast(t('passwordUpdated')); })
        .catch((e) => setErrors({ code: errorMessage(e, t('thatResetCodeCouldNotBeUsed')) }))
        .finally(() => setResetting(false));
      return;
    }
    const next: Record<string, string | undefined> = {
      code: code.trim() !== pendingCode ? t('thatResetCodeDoesNotMatchRequest') : undefined,
      password: passwordError(password),
      confirm: confirm !== password ? t('passwordsDoNotMatch') : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    const account = accounts.get(email);
    if (account) account.password = password;
    else accounts.set(email, { name: 'Alex Morgan', password, verified: true });
    setDone(true);
    actions.showToast(t('passwordUpdated'));
  };
  if (done) {
    return (
      <AuthShell title={t('passwordUpdated4327')} subtitle={t('useYourNewPasswordToSignIn')} onBack={nav.goBack}
        footer={<Button title={t('returnToSignIn')} onPress={() => nav.replace({ name: 'SignIn' })} />}>
        <Banner tone="success" icon="checkmark-circle-outline" title={t('allSet')}
          body={DEMO_MODE ? t('yourPasswordWasChanged') : t('yourPasswordWasChangedAndOtherSessions')} />
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('resetPassword')} subtitle={t('enterTheCodeForAndChooseA', { v0: maskEmail(email) })} onBack={nav.goBack}
      footer={<Button title={t('setNewPassword')} loading={resetting} onPress={submit} />}>
      {DEMO_MODE ? (
        <>
          <Banner tone="info" title={t('previewOnly6CEE')}
            body={t('noEmailExistsInThisPreviewSo')} />
          <Button title={t('fillDemoCode')} variant="secondary" size="medium"
            onPress={() => { if (pendingCode) { setCode(pendingCode); setErrors({}); } }} />
        </>
      ) : (
        <Banner tone="info" title={t('enterYourRecoveryCode')} body={t('enterThe6DigitCodeFromYour')} />
      )}
      <Field label={t('resetCode')} value={code} onChangeText={setCode} error={errors.code}
        keyboardType="number-pad" maxLength={6} placeholder={t('copy6DigitCode')}
        autoComplete="one-time-code" textContentType="oneTimeCode"
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('newPassword')} value={password} onChangeText={setPassword} error={errors.password}
        secure autoComplete="new-password" placeholder={t('atLeast10Characters')}
        returnKeyType="go" onSubmitEditing={submit} />
      {password ? (
        <View style={{ gap: 6 }}>
          <ProgressBar value={strength.value} label={t('passwordStrength', { v0: strength.label })} />
          <AppText variant="caption" color="secondary">{t('passwordStrength677C')} {strength.label}</AppText>
        </View>
      ) : null}
      <Field label={t('confirmNewPassword')} value={confirm} onChangeText={setConfirm} error={errors.confirm}
        secure autoComplete="new-password" placeholder={t('repeatYourNewPassword')}
        returnKeyType="go" onSubmitEditing={submit} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={104} height={92} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="bodyMedium">{t('aPasswordLeriWouldApproveOf')}</AppText>
          <AppText variant="caption" color="secondary">
            {t('aShortPhraseYouCanPictureBeats')} </AppText>
        </View>
      </Card>
    </AuthShell>
  );
}

export function SocialSignInScreen({ nav }: ScreenProps) {
  // Google/Apple sign-in is not configured yet, so no provider buttons
  // are shown anywhere; this screen only explains that honestly and
  // routes back to the working email flows (never a dead end).
  return (
    <AuthShell title={t('socialSignIn')} subtitle={t('notAvailableYetEmailSignInWorks')} onBack={nav.goBack}
      footer={(
        <>
          <Button title={t('signInWithEmail')} onPress={() => nav.replace({ name: 'SignIn' })} />
          <Button title={t('createAnAccount')} variant="secondary"
            onPress={() => nav.replace({ name: 'CreateAccount' })} />
        </>
      )}>
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
        <Illustration variant="welcome" width={210} height={168} />
        <AppText variant="h3" style={{ textAlign: 'center' }}>{t('emailSignInIsTheWayIn')}</AppText>
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          {t('googleAndAppleSignInAreNot')} </AppText>
      </Card>
      <Card>
        <ListRow icon="sync-outline" title={t('planAndProgressInSync')} subtitle={t('streakXPAndSavedWordsOnEvery')} />
        <ListRow icon="chatbubbles-outline" title={t('tutorHistoryKept')} subtitle={t('conversationsAndCorrectionsStayWithYourAccount')} />
        <ListRow icon="shield-checkmark-outline" title={t('youStayInControl')} subtitle={t('exportOrDeleteYourDataAnyTime')} />
      </Card>
      <Card tone="peach">
        <AppText variant="h4">{t('howEmailSignInWorks')}</AppText>
        <AppText color="secondary">{t('copy1CreateYourAccountWithEmailAnd')}</AppText>
        <AppText color="secondary">{t('copy2YourOnboardingPlanIsSavedTo')}</AppText>
        <AppText color="secondary">{t('copy3SignInOnAnyDeviceProgress')}</AppText>
        <AppText variant="caption" color="tertiary">
          {t('whenGoogleAppleSignInIsConnected')} </AppText>
      </Card>
    </AuthShell>
  );
}

export function SessionSecurityScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const [reauth, setReauth] = useState(false);
  const [password, setPassword] = useState('');
  const [reauthError, setReauthError] = useState<string | undefined>();
  const [confirmed, setConfirmed] = useState(false);
  const [changing, setChanging] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [changeError, setChangeError] = useState<string | undefined>();
  const [changeBusy, setChangeBusy] = useState(false);
  const account = accounts.get(state.session.email ?? state.user.email);
  const checkReauth = () => {
    if (!DEMO_MODE) {
      void (async () => {
        try {
          await authApi.reauth(password);
          setReauth(false); setConfirmed(true); setPassword(''); setReauthError(undefined);
          actions.showToast(t('passwordConfirmed'));
        } catch (e) {
          setReauthError(errorMessage(e, t('passwordDoesNotMatch')));
        }
      })();
      return;
    }
    if (account && password !== account.password) { setReauthError(t('passwordDoesNotMatch')); return; }
    setReauth(false); setConfirmed(true); setPassword('');
    actions.showToast(t('passwordConfirmed'));
  };
  const changePassword = () => {
    const err = passwordError(newPw)
      ?? (confirmPw !== newPw ? t('passwordsDoNotMatch') : undefined)
      ?? (!currentPw ? t('enterYourCurrentPassword') : undefined);
    setChangeError(err);
    if (err) return;
    if (DEMO_MODE) {
      if (account && currentPw !== account.password) { setChangeError(t('currentPasswordDoesNotMatch')); return; }
      if (account) account.password = newPw;
      setChanging(false); setCurrentPw(''); setNewPw(''); setConfirmPw('');
      actions.showToast(t('passwordChanged'));
      return;
    }
    setChangeBusy(true);
    authApi.changePassword(currentPw, newPw)
      .then(async () => {
        setChanging(false); setCurrentPw(''); setNewPw(''); setConfirmPw('');
        // PF14: other sessions are revoked server-side; refresh so
        // the Devices list stops showing them as still signed in.
        await actions.refreshBootstrap().catch(() => undefined);
        actions.showToast(t('passwordChangedOtherSessionsWereSignedOut'));
      })
      .catch((e) => setChangeError(errorMessage(e, t('passwordCouldNotBeChanged'))))
      .finally(() => setChangeBusy(false));
  };
  return (
    <Page>
      <ScreenHeader title={t('sessionAndSecurity')} subtitle={t('devicesExpiryAndSensitiveActions')} onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="cloud" minHeight={116}
        title={state.session.signedIn ? t('youAreSignedInSecurely') : t('noActiveSession')}
        subtitle={t('sensitiveActionsAlwaysAskForYourPassword')} />
      <Card>
        <AppText variant="h4">{t('thisSession')}</AppText>
        <AppText color="secondary">{state.session.signedIn ? t('signedInAs', { v0: state.session.email }) : t('notSignedIn')}</AppText>
        <AppText variant="caption" color="tertiary">{state.session.expiresAt ? (DEMO_MODE ? state.session.expiresAt : t('accessTokenExpiresItRefreshesAutomatically', { v0: formatWhen(state.session.expiresAt) })) : (DEMO_MODE ? t('sessionsEndWhenTheAppRestarts') : t('noActiveSession5731'))}</AppText>
      </Card>
      <Card>
        <AppText variant="h4">{t('devices')}</AppText>
        {state.session.devices.map((device) => (
          <ListRow key={device.id} icon="phone-portrait-outline" title={tPhrase(device.name)}
            subtitle={t('lastActive', { v0: DEMO_MODE ? tPhrase(device.lastActive) : formatWhen(device.lastActive) })}
            right={device.current ? <IconTile icon="checkmark" size={30} toneKey="this-device" /> : (
              <Button title={t('revoke')} size="small" variant="secondary"
                onPress={() => { void actions.revokeDevice(device.id).then((ok) => { if (ok) actions.showToast(t('deviceSessionRevoked'), 'info'); }); }} />
            )} />
        ))}
        {state.session.devices.length === 0 ? <AppText variant="caption" color="tertiary">{t('noDevicesListed')}</AppText>
        : state.session.devices.length === 1 ? <AppText variant="caption" color="tertiary">{t('noOtherDevices')}</AppText> : (
          <Button title={t('signOutAllOtherDevices')} variant="secondary" size="medium"
            onPress={() => { void actions.revokeAllDevices(); }} />
        )}
      </Card>
      <Card>
        <AppText variant="h4">{t('sensitiveActions')}</AppText>
        <AppText color="secondary">{t('deletingTheAccountOrExportingDataAsks')}</AppText>
        {confirmed ? <Banner tone="success" title={t('passwordConfirmedE066')} body={t('yourPasswordIsCorrectSensitiveActionsWill')} />
          : <Button title={t('checkMyPassword')} variant="secondary" onPress={() => setReauth(true)} />}
      </Card>
      <Card>
        <AppText variant="h4">{t('password')}</AppText>
        <AppText color="secondary">
          {state.emailVerified
            ? t('yourEmailIsVerified')
            : state.verificationRequired
              ? t('yourEmailStillNeedsVerification')
              : t('emailVerificationIsNotSetUpYet')}
        </AppText>
        <Button title={t('changePassword')} variant="secondary" onPress={() => setChanging(true)} />
      </Card>
      <Button title={t('signOut')} variant="destructive"
        onPress={() => { void actions.signOut(); nav.exitToWelcome(); }} />
      <Dialog visible={changing} title={t('changePassword')} confirmLabel={changeBusy ? t('changing') : t('changePassword')}
        onConfirm={changePassword} onCancel={() => setChanging(false)}>
        <Field label={t('currentPassword')} value={currentPw} onChangeText={setCurrentPw}
          secure autoComplete="password" placeholder={t('yourCurrentPassword')}
          returnKeyType="go" onSubmitEditing={changePassword} />
        <Field label={t('newPassword')} value={newPw} onChangeText={setNewPw} error={changeError}
          secure autoComplete="new-password" placeholder={t('atLeast10Characters')}
          returnKeyType="go" onSubmitEditing={changePassword} />
        <Field label={t('confirmNewPassword')} value={confirmPw} onChangeText={setConfirmPw}
          secure autoComplete="new-password" placeholder={t('repeatYourNewPassword')}
          returnKeyType="go" onSubmitEditing={changePassword} />
      </Dialog>
      <Dialog visible={reauth} title={t('confirmYourPassword')} confirmLabel={t('confirm')}
        onConfirm={checkReauth} onCancel={() => setReauth(false)}>
        <Field label={t('password')} value={password} onChangeText={setPassword} error={reauthError}
          secure autoComplete="password" placeholder={t('yourPassword')} hint={DEMO_MODE ? t('previewAccountPasswordLerivo123') : undefined}
          returnKeyType="go" onSubmitEditing={checkReauth} />
      </Dialog>
    </Page>
  );
}
