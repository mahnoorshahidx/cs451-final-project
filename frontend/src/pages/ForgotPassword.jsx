import "../styles/Login.css";
import { useState } from "react";
import { ArrowLeft, KeyRound, MailCheck, CircleCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { requestPasswordReset, resetPassword } from "../api/api";
import TravelSlideshow from "../components/TravelSlideshow";
import AuthTopBar from "../components/AuthTopBar";
import PasswordInput from "../components/PasswordInput";

export default function ForgotPassword() {
    const [stage, setStage] = useState("email");
    const [email, setEmail] = useState("");
    const [code, setCode] = useState("");
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    async function sendCode(e) {
        e.preventDefault();
        setError("");
        setLoading(true);
        try {
            const normalized = email.trim().toLowerCase();
            await requestPasswordReset(normalized);
            setEmail(normalized);
            setStage("reset");
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }

    async function submitReset(e) {
        e.preventDefault();
        setError("");
        if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.");
        if (password !== confirm) return setError("Passwords do not match.");
        if (!/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(password)) {
            return setError("Use at least 8 characters, including a letter and a number.");
        }
        if (new TextEncoder().encode(password).length > 72) {
            return setError("Password must be no more than 72 UTF-8 bytes.");
        }
        setLoading(true);
        try {
            await resetPassword(email, code, password);
            setPassword("");
            setConfirm("");
            setCode("");
            setStage("done");
        } catch (err) {
            setError(err.fieldErrors?.newPassword || err.message);
        } finally {
            setLoading(false);
        }
    }

    function startOver() {
        setCode("");
        setPassword("");
        setConfirm("");
        setError("");
        setStage("email");
    }

    return (
        <div className="login-page">
            <section className="login-left"><TravelSlideshow /></section>
            <section className="login-right">
                <AuthTopBar />
                <div className="login-container auth-card">
                    {stage === "email" && <>
                        <span className="login-code-icon" aria-hidden="true"><KeyRound size={24} /></span>
                        <p className="welcome-text tb-kicker">Account recovery</p>
                        <h1 className="tb-wide">Forgot password?</h1>
                        <p className="login-subtitle">Enter the email associated with your account.</p>
                        <form className="login-form" onSubmit={sendCode}>
                            <label htmlFor="reset-email">Email address</label>
                            <input id="reset-email" type="email" autoComplete="email" required
                                value={email} onChange={e => setEmail(e.target.value)}
                                placeholder="example@example.com" maxLength={255} />
                            {error && <p className="error-text" role="alert">{error}</p>}
                            <button className="login-button" type="submit" disabled={loading}>
                                {loading ? "Requesting..." : "Send reset code"}
                            </button>
                        </form>
                    </>}
                    {stage === "reset" && <>
                        <span className="login-code-icon" aria-hidden="true"><MailCheck size={24} /></span>
                        <p className="welcome-text tb-kicker">Account recovery</p>
                        <h1 className="tb-wide">Reset password</h1>
                        <p className="login-subtitle">If the account exists, check the Spring Boot console for its 6-digit code. Codes last 10 minutes.</p>
                        <form className="login-form" onSubmit={submitReset}>
                            <label htmlFor="reset-code">Verification code</label>
                            <input id="reset-code" className="login-code-input" inputMode="numeric"
                                autoComplete="one-time-code" maxLength={6} placeholder="000000" required
                                value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
                            <label htmlFor="reset-password">New password</label>
                            <PasswordInput id="reset-password" autoComplete="new-password" required
                                value={password} onChange={e => setPassword(e.target.value)} />
                            <p className="login-code-help">At least 8 characters, including a letter and a number.</p>
                            <label htmlFor="confirm-password">Confirm password</label>
                            <PasswordInput id="confirm-password" autoComplete="new-password" required
                                value={confirm} onChange={e => setConfirm(e.target.value)} />
                            {error && <p className="error-text" role="alert">{error}</p>}
                            <button className="login-button" type="submit" disabled={loading || code.length !== 6}>
                                {loading ? "Resetting..." : "Reset password"}
                            </button>
                        </form>
                        <button type="button" className="login-back-button" disabled={loading} onClick={startOver}>
                            <ArrowLeft size={16} aria-hidden="true" /> Change email or request again
                        </button>
                        <p className="login-code-help">
                            Unused reset codes expire after 10 minutes.
                            Each code can only be used once.
                        </p>                    </>}
                    {stage === "done" && <>
                        <span className="login-code-icon" aria-hidden="true"><CircleCheck size={24} /></span>
                        <p className="welcome-text tb-kicker">Account recovery</p>
                        <h1 className="tb-wide">Password successfully reset</h1>
                        <p className="success-text" role="status">You can now sign in with your new password.</p>
                    </>}
                    <p className="signup-text"><Link to="/login">{stage === "done" ? "Return to login" : "Back to sign in"}</Link></p>
                </div>
            </section>
        </div>
    );
}
