// B1–B7 Authentication. API mode talks to the real auth endpoints
// (docs/bmad/04 §3): register/login/refresh/logout, email verification,
// password reset, session list/revoke. The local account store below is
// used ONLY in the explicit demo build (EXPO_PUBLIC_DEMO_MODE=1).
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  AppText, Banner, Button, Card, Dialog, Field, HeroCard, ListRow, LogoMark,
  IconTile, Illustration, Page, ProgressBar, ScreenHeader, SwitchRow,
} from '../components/ui';
import { useApp, useStrings } from '../state/AppContext';
import { emailError, formatDateTime, passwordError, passwordStrength, ScreenProps } from './shared';
import { DEMO_MODE } from '../data/index';
import { AuthSession, authApi, errorMessage, fieldErrors, userApi } from '../data/api';
import { RepositoryError } from '../data/repository';
import { capProfileNameInput, dateOfBirthError, formatDateOfBirthInput, parseRegisterDraft, serializeRegisterDraft } from '../domain/format';
import { clearDraft, readDraftSync, registerDraftKey, writeDraft } from '../data/localDrafts';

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
    const next = { email: emailError(email), password: password ? undefined : 'Enter your password.' };
    setErrors(next);
    if (next.email || next.password) return;
    if (DEMO_MODE && state.offline) { setErrors({ form: 'You are offline. Reconnect and try again — your entries are kept.' }); return; }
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
          actions.showToast(`Welcome back, ${session.user.name.split(' ')[0]}.`);
          nav.enterApp();
        } catch (e) {
          if (e instanceof RepositoryError && e.code === 'EMAIL_NOT_VERIFIED') {
            nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() });
            return;
          }
          const retryAfter = e instanceof RepositoryError ? e.details?.retryAfterSeconds : undefined;
          if (typeof retryAfter === 'number') setLockSeconds(retryAfter);
          setErrors({ form: errorMessage(e, 'Sign-in failed. Please try again.') });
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
        if (count >= 3) { setLockSeconds(30); setAttempts(0); setErrors({ form: 'Too many attempts. Wait 30 seconds before trying again.' }); }
        else setErrors({ form: 'Email or password does not match our records. Check both and try again.' });
        return;
      }
      if (!account.verified) { newCode(); nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() }); return; }
      actions.signIn(email.trim().toLowerCase(), account.name);
      actions.showToast(`Welcome back, ${account.name.split(' ')[0]}.`);
      nav.enterApp();
    }, 650);
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to continue your learning plan." onBack={nav.goBack}
      footer={(
        <>
          <Button title={lockSeconds > 0 ? `Try again in ${lockSeconds}s` : 'Sign in'} loading={loading}
            disabled={lockSeconds > 0} onPress={submit} />
          <Button title="Create an account" variant="tertiary" onPress={() => nav.navigate({ name: 'CreateAccount' })} />
        </>
      )}>
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        <Illustration variant="welcome" width={76} height={60} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyMedium">Your streak is waiting</AppText>
          <AppText variant="caption" color="secondary">Sign in and pick up today's mission where you left it.</AppText>
        </View>
      </Card>
      {errors.form ? <Banner tone="danger" icon="alert-circle-outline" title="Sign-in problem" body={errors.form} /> : null}
      <Field label={t('emailAddress')} value={email} onChangeText={setEmail} error={errors.email}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com"
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('passwordLabel')} value={password} onChangeText={setPassword} error={errors.password}
        secure autoComplete="password" placeholder="Your password"
        returnKeyType="go" onSubmitEditing={submit} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title="Forgot password?" variant="tertiary" size="small" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'ForgotPassword' })} />
        <Button title="Google / Apple sign-in" variant="tertiary" size="small" style={{ flex: 1 }}
          onPress={() => nav.navigate({ name: 'SocialSignIn' })} />
      </View>
      {DEMO_MODE ? (
        <Banner tone="info" title="Preview account"
          body="Use alex@example.com with password lerivo123, or create a new account. Nothing leaves this device." />
      ) : (
        <Banner tone="info" title="Your LERIVO account"
          body="Sign in with the email and password you registered with. Your progress syncs from the server." />
      )}
    </AuthShell>
  );
}

export function CreateAccountScreen({ nav }: ScreenProps) {
  const { state, actions } = useApp();
  const t = useStrings();
  const [dateOfBirth, setDateOfBirth] = useState('');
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
  const strength = passwordStrength(password);

  const submit = () => {
    const next: Record<string, string | undefined> = {
      name: name.trim().length < 2 ? 'Enter your name.' : undefined,
      email: emailError(email),
      password: passwordError(password),
      confirm: confirm !== password ? 'Passwords do not match.' : undefined,
      dateOfBirth: dateOfBirthError(dateOfBirth),
      age: ageConfirmed ? undefined : 'Confirm you are 16 or older to create an account.',
      form: DEMO_MODE && accounts.has(email.trim().toLowerCase()) ? 'An account with this email already exists. Sign in instead.' : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    if (DEMO_MODE && state.offline) { setErrors({ form: 'You are offline. Your entries are kept — reconnect and submit again.' }); return; }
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
                `Account created, but your product-updates opt-in was not saved: ${errorMessage(e)} You can turn it on in Privacy and data.`,
                'error',
              );
            }
          }
          if (!session.verificationRequired || session.emailVerified) {
            await actions.completeSignIn(session);
            actions.showToast(session.emailVerified
              ? 'Welcome to LERIVO.'
              : 'Welcome to LERIVO. Email verification is not set up yet, so your account is ready to use.');
            nav.enterApp();
          } else {
            nav.navigate({ name: 'VerifyEmail', email: email.trim().toLowerCase() });
          }
        } catch (e) {
          setErrors({ ...fieldErrors(e), form: errorMessage(e, 'Could not create your account.') });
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
    <AuthShell title={t('createAccount')} subtitle="Your plan, progress, and tutor stay in sync. LERIVO is for ages 16+." onBack={nav.goBack}
      footer={<Button title={t('createAccountButton')} loading={loading} onPress={submit} />}>
      {errors.form ? <Banner tone="danger" icon="alert-circle-outline" title="Could not create account" body={errors.form} /> : null}
      {state.onboardingRestored && state.onboarding.completed ? (
        <Banner tone="info" icon="refresh-outline" title="Your plan was restored"
          body="Your onboarding answers survived the refresh and will be saved to your new account." />
      ) : state.onboardingRestored ? (
        <Banner tone="warning" icon="alert-circle-outline" title="Onboarding not finished"
          body="Some onboarding answers were restored, but the plan is not complete yet. Go back to finish it so your level and goal are set correctly."
          actionLabel="Finish onboarding" onAction={() => nav.navigate({ name: 'OnboardingGoal' })} />
      ) : null}
      <Field label={t('fullName')} value={name} onChangeText={(v) => setName(capProfileNameInput(v))} error={errors.name} autoComplete="name" placeholder="Your name"
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('emailAddress')} value={email} onChangeText={setEmail} error={errors.email}
        keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com"
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('dateOfBirth')} value={dateOfBirth}
        onChangeText={(v) => setDateOfBirth(formatDateOfBirthInput(v))} error={errors.dateOfBirth}
        keyboardType="number-pad" autoComplete="birthdate-full" placeholder="2008-05-17"
        hint="Used only to check you are 16 or older."
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label={t('passwordLabel')} value={password} onChangeText={setPassword} error={errors.password}
        secure autoComplete="new-password" placeholder="At least 10 characters"
        returnKeyType="go" onSubmitEditing={submit} />
      {password ? (
        <View style={{ gap: 6 }}>
          <ProgressBar value={strength.value} label={`Password strength ${strength.label}`} />
          <AppText variant="caption" color="secondary">Password strength: {strength.label}</AppText>
        </View>
      ) : null}
      <Field label={t('confirmPassword')} value={confirm} onChangeText={setConfirm} error={errors.confirm}
        secure autoComplete="new-password" placeholder="Repeat your password"
        returnKeyType="go" onSubmitEditing={submit} />
      <SwitchRow title={t('ageAttestation')} subtitle={errors.age ?? 'Required — accounts under 16 cannot be created.'}
        value={ageConfirmed} onValueChange={setAgeConfirmed} />
      <SwitchRow title="Product updates by email" subtitle="Optional marketing. Off unless you turn it on."
        value={marketing} onValueChange={setMarketing} />
      <Card tone="soft" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="welcome" width={92} height={86} radius={18} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="bodyMedium">Your plan travels with you</AppText>
          <AppText variant="caption" color="secondary">Streak, XP, saved words and tutor history stay in sync on every device.</AppText>
        </View>
      </Card>
      <AppText variant="caption" color="secondary">
        {DEMO_MODE ? 'By creating an account you agree to the terms and privacy note in Help and support.' : 'By creating an account you agree to the terms and privacy policy in Help and support.'}
      </AppText>
      <Button title="I already have an account" variant="tertiary" size="small"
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
            setError('Email verified. Sign in again to continue.');
            return;
          }
          await actions.completeSignIn({ ...pendingSession, emailVerified: true });
          pendingSession = null;
          actions.showToast('Email verified. Welcome to LERIVO.');
          nav.enterApp();
        } catch (e) {
          setError(errorMessage(e, 'That code could not be verified. Request a new one and try again.'));
        } finally { setVerifying(false); }
      })();
      return;
    }
    if (code.trim() !== sentCode) { setError('That code does not match. Check the 6 digits and try again.'); return; }
    const account = accounts.get(email);
    if (account) { account.verified = true; actions.signIn(email, account.name); }
    else actions.signIn(email);
    actions.showToast('Email verified. Welcome to LERIVO.');
    nav.enterApp();
  };

  return (
    <AuthShell title="Verify your email" subtitle={`Enter the 6-digit code for ${maskEmail(email)}.`} onBack={nav.goBack}
      footer={<Button title="Verify and continue" loading={verifying} disabled={code.trim().length !== 6} onPress={verify} />}>
      {DEMO_MODE ? (
        <>
          <Banner tone="info" title="Preview only"
            body="No email exists in this preview, so no code was sent. Use the demo code button to fill the preview code." />
          <Button title="Fill demo code" variant="secondary" size="medium"
            onPress={() => { setCode(sentCode); setError(undefined); }} />
        </>
      ) : (
        <Banner tone="info" title="Check your inbox"
          body="Enter the 6-digit code we emailed you. It expires in 15 minutes; request a new one below if needed. If email delivery is not set up, the operator can give you a manual code." />
      )}
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }} accessibilityElementsHidden>
        {[0,1,2,3,4,5].map((i) => (
          <View key={i} style={{
            width: 14, height: 14, borderRadius: 7,
            backgroundColor: code[i] ? '#7C3AED' : 'rgba(139,124,246,0.3)',
          }} />
        ))}
      </View>
      <Field label="Verification code" value={code} onChangeText={setCode} error={error}
        keyboardType="number-pad" maxLength={6} placeholder="6-digit code"
        autoComplete="one-time-code" textContentType="oneTimeCode"
        returnKeyType="go" onSubmitEditing={verify} />
      <Button title={seconds > 0 ? `Resend code in ${seconds}s` : 'Resend code'} variant="secondary"
        disabled={seconds > 0}
        onPress={() => {
          if (!DEMO_MODE) {
            (pendingSession ? Promise.resolve() : authApi.restore().then((s) => { pendingSession = s; }).catch(() => undefined))
              .then(() => authApi.resendVerification())
              .then(() => { setSeconds(60); setError(undefined); actions.showToast('A new code was sent.', 'info'); })
              .catch((e) => setError(errorMessage(e, 'Could not resend the code.')));
            return;
          }
          setSentCode(newCode()); setSeconds(30); setError(undefined); actions.showToast('A new code was generated.', 'info');
        }} />
      {changing ? (
        <Card>
          <Field label="New email address" value={newEmail} onChangeText={setNewEmail}
            keyboardType="email-address" autoCapitalize="none" error={emailError(newEmail)} />
          <Button title="Use this email" size="medium" disabled={!!emailError(newEmail)}
            onPress={() => {
              if (!DEMO_MODE) {
                // Contract 04 has no change-email endpoint yet.
                setError('Changing email before verification is not available yet. Sign in with the original email, or create the account again with the correct address.');
                setChanging(false);
                return;
              }
              nav.replace({ name: 'VerifyEmail', email: newEmail.trim().toLowerCase() }); setChanging(false);
            }} />
        </Card>
      ) : (
        <Button title="Change email" variant="tertiary" size="small" onPress={() => setChanging(true)} />
      )}
      <AppText variant="caption" color="tertiary">Expired or already verified? Request a new code, or sign in — verified accounts go straight to Home.</AppText>
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={104} height={96} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="bodyMedium">Almost there</AppText>
          <AppText variant="caption" color="secondary">
            Codes expire quickly for your safety. Check spam or promotions if it does not arrive in a minute.
          </AppText>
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
            setError(errorMessage(e, 'Could not send reset instructions.'));
          }
        })
        .finally(() => setLoading(false));
      return;
    }
    setTimeout(() => { setLoading(false); newCode(); setSent(true); }, 600);
  };
  return (
    <AuthShell title="Forgot password" subtitle="We will help you set a new one." onBack={nav.goBack}
      footer={sent || notConfigured ? (
        <Button title="Enter reset code" onPress={() => nav.navigate({ name: 'ResetPassword', email: email.trim().toLowerCase() })} />
      ) : <Button title={DEMO_MODE ? 'Send reset instructions' : 'Request a recovery code'} loading={loading} onPress={submit} />}>
      {notConfigured ? (
        <>
          <Banner tone="warning" icon="mail-outline" title="Email delivery is not set up yet"
            body="No reset email was sent. Ask the LERIVO operator for a manual recovery code for your account, then enter it with your email on the next screen. The code expires in 30 minutes." />
        </>
      ) : sent ? (
        <>
          <Banner tone="success" icon="mail-outline" title="Check your inbox"
            body={DEMO_MODE ? 'If an account exists for that email, reset instructions are on the way. Continue to enter the code on the next screen.' : 'If an account exists for that email, reset instructions are on the way.'} />
          <Button title="Resend instructions" variant="secondary" onPress={() => {
            if (DEMO_MODE) { newCode(); return; }
            authApi.forgotPassword(email.trim().toLowerCase()).catch(() => undefined);
          }} />
        </>
      ) : (
        <>
        <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Illustration variant="cloud" width={92} height={68} radius={20} bubble="No worries" />
          <AppText color="secondary" style={{ flex: 1 }}>It happens to everyone. We will get you back to practising in a minute.</AppText>
        </Card>
        <Field label="Email address" value={email} onChangeText={setEmail} error={error}
          keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="you@example.com"
          hint="For privacy, we do not confirm whether an account exists."
          returnKeyType="send" onSubmitEditing={submit} />
        <Card>
          <AppText variant="h4">How resetting works</AppText>
          {([
            ['mail-outline', 'We email a 6-digit code if delivery is configured; otherwise the operator can give you a manual code.'],
            ['key-outline', 'You choose a new password with that code.'],
            ['flame-outline', 'Your streak, XP and saved words stay exactly as they are.'],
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
        code: code.trim() ? undefined : 'Enter the reset code from your email.',
        password: passwordError(password),
        confirm: confirm !== password ? 'Passwords do not match.' : undefined,
      };
      setErrors(next);
      if (Object.values(next).some(Boolean)) return;
      setResetting(true);
      authApi.resetPassword(email, code.trim(), password)
        .then(() => { setDone(true); actions.showToast('Password updated.'); })
        .catch((e) => setErrors({ code: errorMessage(e, 'That reset code could not be used. Request a new one.') }))
        .finally(() => setResetting(false));
      return;
    }
    const next: Record<string, string | undefined> = {
      code: code.trim() !== pendingCode ? 'That reset code does not match. Request a new one from Forgot password.' : undefined,
      password: passwordError(password),
      confirm: confirm !== password ? 'Passwords do not match.' : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    const account = accounts.get(email);
    if (account) account.password = password;
    else accounts.set(email, { name: 'Alex Morgan', password, verified: true });
    setDone(true);
    actions.showToast('Password updated.');
  };
  if (done) {
    return (
      <AuthShell title="Password updated" subtitle="Use your new password to sign in." onBack={nav.goBack}
        footer={<Button title="Return to sign in" onPress={() => nav.replace({ name: 'SignIn' })} />}>
        <Banner tone="success" icon="checkmark-circle-outline" title="All set"
          body={DEMO_MODE ? 'Your password was changed.' : 'Your password was changed and other sessions were signed out.'} />
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Reset password" subtitle={`Enter the code for ${maskEmail(email)} and choose a new password.`} onBack={nav.goBack}
      footer={<Button title="Set new password" loading={resetting} onPress={submit} />}>
      {DEMO_MODE ? (
        <>
          <Banner tone="info" title="Preview only"
            body="No email exists in this preview, so no code was sent. Use the demo code button to fill the preview code." />
          <Button title="Fill demo code" variant="secondary" size="medium"
            onPress={() => { if (pendingCode) { setCode(pendingCode); setErrors({}); } }} />
        </>
      ) : (
        <Banner tone="info" title="Enter your recovery code" body="Enter the 6-digit code from your email — or the manual code from the operator — and choose a new password. All other sessions will be signed out." />
      )}
      <Field label="Reset code" value={code} onChangeText={setCode} error={errors.code}
        keyboardType="number-pad" maxLength={6} placeholder="6-digit code"
        autoComplete="one-time-code" textContentType="oneTimeCode"
        returnKeyType="go" onSubmitEditing={submit} />
      <Field label="New password" value={password} onChangeText={setPassword} error={errors.password}
        secure autoComplete="new-password" placeholder="At least 10 characters"
        returnKeyType="go" onSubmitEditing={submit} />
      {password ? (
        <View style={{ gap: 6 }}>
          <ProgressBar value={strength.value} label={`Password strength ${strength.label}`} />
          <AppText variant="caption" color="secondary">Password strength: {strength.label}</AppText>
        </View>
      ) : null}
      <Field label="Confirm new password" value={confirm} onChangeText={setConfirm} error={errors.confirm}
        secure autoComplete="new-password" placeholder="Repeat your new password"
        returnKeyType="go" onSubmitEditing={submit} />
      <Card tone="peach" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Illustration variant="cloud" width={104} height={92} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="bodyMedium">A password Leri would approve of</AppText>
          <AppText variant="caption" color="secondary">
            A short phrase you can picture beats a jumble of symbols — and never reuse your email password.
          </AppText>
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
    <AuthShell title="Social sign-in" subtitle="Not available yet — email sign-in works fully." onBack={nav.goBack}
      footer={(
        <>
          <Button title="Sign in with email" onPress={() => nav.replace({ name: 'SignIn' })} />
          <Button title="Create an account" variant="secondary"
            onPress={() => nav.replace({ name: 'CreateAccount' })} />
        </>
      )}>
      <Card tone="soft" style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
        <Illustration variant="welcome" width={210} height={168} />
        <AppText variant="h3" style={{ textAlign: 'center' }}>Email sign-in is the way in</AppText>
        <AppText color="secondary" style={{ textAlign: 'center' }}>
          Google and Apple sign-in are not set up yet, so we do not show
          buttons that cannot work. Your email account does everything:
        </AppText>
      </Card>
      <Card>
        <ListRow icon="sync-outline" title="Plan and progress in sync" subtitle="Streak, XP and saved words on every device" />
        <ListRow icon="chatbubbles-outline" title="Tutor history kept" subtitle="Conversations and corrections stay with your account" />
        <ListRow icon="shield-checkmark-outline" title="You stay in control" subtitle="Export or delete your data any time in Privacy" />
      </Card>
      <Card tone="peach">
        <AppText variant="h4">How email sign-in works</AppText>
        <AppText color="secondary">1. Create your account with email and a password.</AppText>
        <AppText color="secondary">2. Your onboarding plan is saved to that account.</AppText>
        <AppText color="secondary">3. Sign in on any device — progress follows you.</AppText>
        <AppText variant="caption" color="tertiary">
          When Google/Apple sign-in is connected, it will appear here and
          link to the same account. Nothing to set up today.
        </AppText>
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
          actions.showToast('Password confirmed.');
        } catch (e) {
          setReauthError(errorMessage(e, 'Password does not match.'));
        }
      })();
      return;
    }
    if (account && password !== account.password) { setReauthError('Password does not match.'); return; }
    setReauth(false); setConfirmed(true); setPassword('');
    actions.showToast('Password confirmed.');
  };
  const changePassword = () => {
    const err = passwordError(newPw)
      ?? (confirmPw !== newPw ? 'Passwords do not match.' : undefined)
      ?? (!currentPw ? 'Enter your current password.' : undefined);
    setChangeError(err);
    if (err) return;
    if (DEMO_MODE) {
      if (account && currentPw !== account.password) { setChangeError('Current password does not match.'); return; }
      if (account) account.password = newPw;
      setChanging(false); setCurrentPw(''); setNewPw(''); setConfirmPw('');
      actions.showToast('Password changed.');
      return;
    }
    setChangeBusy(true);
    authApi.changePassword(currentPw, newPw)
      .then(async () => {
        setChanging(false); setCurrentPw(''); setNewPw(''); setConfirmPw('');
        // PF14: other sessions are revoked server-side; refresh so
        // the Devices list stops showing them as still signed in.
        await actions.refreshBootstrap().catch(() => undefined);
        actions.showToast('Password changed. Other sessions were signed out.');
      })
      .catch((e) => setChangeError(errorMessage(e, 'Password could not be changed.')))
      .finally(() => setChangeBusy(false));
  };
  return (
    <Page>
      <ScreenHeader title="Session and security" subtitle="Devices, expiry, and sensitive actions." onBack={nav.goBack} />
      <HeroCard variant="soft" illustration="cloud" minHeight={116}
        title={state.session.signedIn ? 'You are signed in securely' : 'No active session'}
        subtitle="Sensitive actions always ask for your password again." />
      <Card>
        <AppText variant="h4">This session</AppText>
        <AppText color="secondary">{state.session.signedIn ? `Signed in as ${state.session.email}` : 'Not signed in'}</AppText>
        <AppText variant="caption" color="tertiary">{state.session.expiresAt ? (DEMO_MODE ? state.session.expiresAt : `Access token expires ${formatWhen(state.session.expiresAt)}; it refreshes automatically.`) : (DEMO_MODE ? 'Sessions end when the app restarts.' : 'No active session.')}</AppText>
      </Card>
      <Card>
        <AppText variant="h4">Devices</AppText>
        {state.session.devices.map((device) => (
          <ListRow key={device.id} icon="phone-portrait-outline" title={device.name}
            subtitle={`Last active: ${DEMO_MODE ? device.lastActive : formatWhen(device.lastActive)}`}
            right={device.current ? <IconTile icon="checkmark" size={30} toneKey="this-device" /> : (
              <Button title="Revoke" size="small" variant="secondary"
                onPress={() => { void actions.revokeDevice(device.id).then((ok) => { if (ok) actions.showToast('Device session revoked.', 'info'); }); }} />
            )} />
        ))}
        {state.session.devices.length === 0 ? <AppText variant="caption" color="tertiary">No devices listed.</AppText>
        : state.session.devices.length === 1 ? <AppText variant="caption" color="tertiary">No other devices.</AppText> : (
          <Button title="Sign out all other devices" variant="secondary" size="medium"
            onPress={() => { void actions.revokeAllDevices(); }} />
        )}
      </Card>
      <Card>
        <AppText variant="h4">Sensitive actions</AppText>
        <AppText color="secondary">Deleting the account or exporting data asks for your password again at that moment. Confirming here only checks your password — it does not unlock anything.</AppText>
        {confirmed ? <Banner tone="success" title="Password confirmed" body="Your password is correct. Sensitive actions will still ask again when you use them." />
          : <Button title="Check my password" variant="secondary" onPress={() => setReauth(true)} />}
      </Card>
      <Card>
        <AppText variant="h4">Password</AppText>
        <AppText color="secondary">
          {state.emailVerified
            ? 'Your email is verified.'
            : state.verificationRequired
              ? 'Your email still needs verification.'
              : 'Email verification is not set up yet, so your account is not gated on it.'}
        </AppText>
        <Button title="Change password" variant="secondary" onPress={() => setChanging(true)} />
      </Card>
      <Button title="Sign out" variant="destructive"
        onPress={() => { void actions.signOut(); nav.exitToWelcome(); }} />
      <Dialog visible={changing} title="Change password" confirmLabel={changeBusy ? 'Changing…' : 'Change password'}
        onConfirm={changePassword} onCancel={() => setChanging(false)}>
        <Field label="Current password" value={currentPw} onChangeText={setCurrentPw}
          secure autoComplete="password" placeholder="Your current password"
          returnKeyType="go" onSubmitEditing={changePassword} />
        <Field label="New password" value={newPw} onChangeText={setNewPw} error={changeError}
          secure autoComplete="new-password" placeholder="At least 10 characters"
          returnKeyType="go" onSubmitEditing={changePassword} />
        <Field label="Confirm new password" value={confirmPw} onChangeText={setConfirmPw}
          secure autoComplete="new-password" placeholder="Repeat your new password"
          returnKeyType="go" onSubmitEditing={changePassword} />
      </Dialog>
      <Dialog visible={reauth} title="Confirm your password" confirmLabel="Confirm"
        onConfirm={checkReauth} onCancel={() => setReauth(false)}>
        <Field label="Password" value={password} onChangeText={setPassword} error={reauthError}
          secure autoComplete="password" placeholder="Your password" hint={DEMO_MODE ? 'Preview account password: lerivo123' : undefined}
          returnKeyType="go" onSubmitEditing={checkReauth} />
      </Dialog>
    </Page>
  );
}
