import Modal from "./Modal";
import PasswordForm from "./PasswordForm";
import { useApp } from "../contexts/AppContext";

// Shown after logging in with a default password (e.g. the bootstrap admin/admin).
export default function ChangePasswordPrompt() {
  const { user, setUser, logout } = useApp();
  const done = () => setUser({ ...user, mustChangePassword: false });
  return (
    <Modal isOpen onClose={logout} title="Please choose a new password">
      <p className="text-sm text-zinc-600 mb-3">
        You're using a default password that anyone could guess. Pick a new one to continue.
      </p>
      <PasswordForm onDone={done} />
    </Modal>
  );
}
