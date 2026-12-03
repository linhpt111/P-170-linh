/* The application is one screen, the workbench (workbench/Workbench.jsx).
 * There is no sign-in: it is a single local analyst's workspace. */

import React from "react";
import { Workbench } from "./workbench/Workbench.jsx";

export default function App() {
  return <Workbench />;
}
