import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../contexts/AppContext";

export default function AuthPage({ mode }) {
  const isRegister = mode === "register";
  const { setUser } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", password: "", confirm: "", nickname: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const update = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (isRegister && form.password !== form.confirm) {
      setError("Passwords don't match.");
      return;
    }
    setLoading(true);
    try {
      const body = isRegister
        ? { username: form.username.trim(), password: form.password, nickname: form.nickname.trim() }
        : { username: form.username.trim(), password: form.password };
      const user = await api(isRegister ? "/register" : "/login", { method: "POST", body });
      setUser(user);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-full flex flex-col items-center justify-center px-4 py-10 bg-gradient-to-b from-red-50 to-white">
      <img src="/kttlogo.png" alt="" className="w-20 h-20 mb-4" />
      <form onSubmit={submit} className="card w-full max-w-sm flex flex-col gap-3">
        <h1 className="text-2xl font-bold text-center text-brand">
          {isRegister ? "Create an account" : "KwikTrip Tracker"}
        </h1>
        {!isRegister && <p className="text-sm text-center text-zinc-500 -mt-1">Log in to track your stores</p>}

        <label className="text-sm font-medium">
          Username
          <input name="username" autoComplete="username" required value={form.username} onChange={update} className="w-full mt-1" />
        </label>
        {isRegister && (
          <label className="text-sm font-medium">
            Display name <span className="text-zinc-400 font-normal">(what friends see)</span>
            <input name="nickname" maxLength={40} value={form.nickname} onChange={update} className="w-full mt-1" />
          </label>
        )}
        <label className="text-sm font-medium">
          Password
          <input
            type="password"
            name="password"
            autoComplete={isRegister ? "new-password" : "current-password"}
            required
            minLength={isRegister ? 6 : undefined}
            value={form.password}
            onChange={update}
            className="w-full mt-1"
          />
        </label>
        {isRegister && (
          <label className="text-sm font-medium">
            Confirm password
            <input type="password" name="confirm" autoComplete="new-password" required value={form.confirm} onChange={update} className="w-full mt-1" />
          </label>
        )}

        {error && <p className="text-sm text-red-600 text-center">{error}</p>}

        <button type="submit" className="btn w-full mt-1" disabled={loading}>
          {loading ? "Please wait…" : isRegister ? "Create account" : "Log in"}
        </button>

        <p className="text-sm text-center text-zinc-600">
          {isRegister ? (
            <>
              Already have an account? <Link to="/" className="text-brand font-semibold">Log in</Link>
            </>
          ) : (
            <>
              New here? <Link to="/register" className="text-brand font-semibold">Create an account</Link>
            </>
          )}
        </p>
      </form>
    </div>
  );
}
