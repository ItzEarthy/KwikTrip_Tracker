import { useNavigate } from "react-router-dom";
import { useApp } from "../contexts/AppContext";

export default function Navbar({ title = "KwikTrip Tracker", onBack }) {
  const navigate = useNavigate();
  const { openHistory } = useApp();

  return (
    <header className="app-header">
      <button
        onClick={onBack || (() => navigate("/"))}
        className="text-white text-xl w-9 h-9 rounded-full hover:bg-white/15"
        aria-label="Back to home"
      >
        ←
      </button>
      <div className="flex items-center gap-2 min-w-0">
        <img src="/kttlogo.png" alt="" className="w-7 h-7" />
        <h1 className="text-white text-lg font-bold truncate">{title}</h1>
      </div>
      <button
        onClick={openHistory}
        className="text-white text-xl w-9 h-9 rounded-full hover:bg-white/15"
        aria-label="Visit history"
        title="Visit history"
      >
        📋
      </button>
    </header>
  );
}
