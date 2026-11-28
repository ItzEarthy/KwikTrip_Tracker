import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useApp } from "./contexts/AppContext";
import AuthPage from "./components/AuthPage";
import Landing from "./components/Landing";
import VisitHistory from "./components/VisitHistory";
import ChangePasswordPrompt from "./components/ChangePasswordPrompt";

// The map pulls in Leaflet, so load it (and other pages) on demand.
const MapView = lazy(() => import("./components/MapView"));
const FriendDashboard = lazy(() => import("./components/FriendDashboard"));
const FriendManagement = lazy(() => import("./components/FriendManagement"));
const UserProfile = lazy(() => import("./components/UserProfile"));
const AdminPortal = lazy(() => import("./components/AdminPortal"));

function Loading() {
  return <div className="h-full flex items-center justify-center text-zinc-500">Loading…</div>;
}

export default function App() {
  const { user, checking } = useApp();

  if (checking) return <Loading />;

  if (!user) {
    return (
      <Routes>
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="*" element={<AuthPage mode="login" />} />
      </Routes>
    );
  }

  return (
    <>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/map" element={<MapView />} />
          <Route path="/map/:friendId" element={<MapView />} />
          <Route path="/friends" element={<FriendDashboard />} />
          <Route path="/friend-management" element={<FriendManagement />} />
          <Route path="/profile" element={<UserProfile />} />
          {user.isAdmin && <Route path="/admin" element={<AdminPortal />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <VisitHistory />
      {user.mustChangePassword && <ChangePasswordPrompt />}
    </>
  );
}
