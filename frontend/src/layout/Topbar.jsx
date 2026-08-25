import React from "react";
import { Bell, CircleHelp, LogOut, Search, UserRound } from "lucide-react";

export function Topbar({ session, onLogout }) {
  return (
    <header className="topbar">
      <div className="topbar-product">
        <strong>Fabric Data</strong>
        <span>Data intelligence</span>
      </div>
      <label className="topbar-search">
        <Search size={15} />
        <input type="search" placeholder="Search items and workspaces" aria-label="Search items and workspaces" />
      </label>
      <div className="topbar-actions">
        <button className="topbar-icon-action" type="button" title="Help" aria-label="Help">
          <CircleHelp size={16} />
        </button>
        <button className="topbar-icon-action" type="button" title="Notifications" aria-label="Notifications">
          <Bell size={16} />
        </button>
        {session ? (
          <div className="topbar-user">
            <span className="topbar-user-icon"><UserRound size={16} /></span>
            <span>
              <strong>{session.displayName}</strong>
              <small>{session.role}</small>
            </span>
            <button className="icon-button" type="button" onClick={onLogout} title="Sign out" aria-label="Sign out">
              <LogOut size={16} />
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
