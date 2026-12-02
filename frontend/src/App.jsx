/* The application: sign in, then the workbench.
 *
 * Everything after sign-in — files, views, assistant, review — is one screen,
 * the workbench (workbench/Workbench.jsx). This file only decides who gets it.
 */

import React, { useState } from "react";
import { LoginView } from "./auth/LoginView.jsx";
import { getSession, logout } from "./auth/session.js";
import { Workbench } from "./workbench/Workbench.jsx";

export default function App() {
  const [session, setSession] = useState(() => getSession());
  const signOut = () => {
    logout();
    setSession(null);
  };

  if (!session) return <LoginView onLogin={setSession} />;
  if (session.role !== "da") return <RoleComingSoon session={session} onLogout={signOut} />;
  return <Workbench key={session.id} session={{ ...session, roleLabel: "Data Analyst" }} onLogout={signOut} />;
}

function RoleComingSoon({ session, onLogout }) {
  const title = session.role === "admin" ? "Admin workspace" : "User workspace";
  return (
    <main className="role-soon-shell">
      <section className="role-soon-card">
        <span className="fabric-kicker">{session.role}</span>
        <h1>{title} is coming soon</h1>
        <p>
          You are signed in as <b>{session.displayName}</b>. The current build enables the Data Analyst role only;
          user and admin workflows will be added later.
        </p>
        <button className="secondary-button" type="button" onClick={onLogout}>Sign out</button>
      </section>
    </main>
  );
}
