import { useMemo, useState, type FormEvent } from "react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import {
  MIN_PASSWORD_LENGTH,
  getPasswordRecoveryTokensFromLocation,
  requestPasswordReset,
  updatePasswordWithRecoveryToken,
} from "../../services/authService";

type ResetPasswordPageProps = {
  onComplete: () => void;
};

export function ResetPasswordPage({ onComplete }: ResetPasswordPageProps) {
  const recoveryTokens = useMemo(() => getPasswordRecoveryTokensFromLocation(), []);
  const [linkFailed] = useState(() => /[#?&]error(_code)?=/.test(window.location.hash + window.location.search));
  const [email, setEmail] = useState("");
  const [requestSent, setRequestSent] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  async function handleRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setRequestSent(false);
    setIsRequesting(true);

    try {
      await requestPasswordReset(email);
      setRequestSent(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "We could not send the reset link.");
    } finally {
      setIsRequesting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (!recoveryTokens?.accessToken) {
      setError("This reset link is not valid. Please request a new one.");
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsUpdating(true);

    try {
      await updatePasswordWithRecoveryToken(recoveryTokens.accessToken, newPassword);
      setStatusMessage("Password updated. Returning to login...");
      window.history.replaceState({}, "", "/login");
      window.setTimeout(onComplete, 700);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update password.");
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            AfraMedico OS Platform
          </p>
          <h1 className="mt-2 text-3xl font-semibold text-emerald-950">Reset Password</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {recoveryTokens?.accessToken
              ? "Choose a new password for your AfraMedico account."
              : "Enter your email address and we will send you a link to choose a new password."}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{recoveryTokens?.accessToken ? "Choose New Password" : "Send Reset Link"}</CardTitle>
          </CardHeader>
          <CardContent>
            {!recoveryTokens?.accessToken ? (
              <form className="space-y-4" onSubmit={handleRequest}>
                {linkFailed && !requestSent ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                    This link has expired or was already used. Please request a new one.
                  </div>
                ) : null}
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground" htmlFor="reset-email">
                    Email
                  </label>
                  <Input
                    autoComplete="email"
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </div>
                {error ? (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {error}
                  </div>
                ) : null}
                {requestSent ? (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                    If this address has an AfraMedico account, a reset link is on its way. Please also check your spam folder. If no email arrives, contact partners@aframedico.com.
                  </div>
                ) : null}
                <div className="flex gap-2">
                  <Button disabled={isRequesting} type="submit">
                    {isRequesting ? "Sending..." : "Send Reset Link"}
                  </Button>
                  <Button type="button" variant="secondary" onClick={onComplete}>
                    Back to Login
                  </Button>
                </div>
              </form>
            ) : (
              <form className="space-y-4" onSubmit={handleSubmit}>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground" htmlFor="new-password">
                    New password
                  </label>
                  <Input
                    autoComplete="new-password"
                    id="new-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    type="password"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground" htmlFor="confirm-password">
                    Confirm password
                  </label>
                  <Input
                    autoComplete="new-password"
                    id="confirm-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    required
                  />
                </div>
                {error ? (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    {error}
                  </div>
                ) : null}
                {statusMessage ? (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                    {statusMessage}
                  </div>
                ) : null}
                <Button className="w-full" disabled={isUpdating} type="submit">
                  {isUpdating ? "Updating..." : "Update Password"}
                </Button>
                <p className="text-xs leading-5 text-muted-foreground">
                  Use at least {MIN_PASSWORD_LENGTH} characters. After the update you will return to the sign-in page.
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
