import { useCallback, useEffect, useState } from "react";
import { fileForm, requestJson } from "../services/api.js";

/* The analyst's profile, requirement documents and learned rules. */
export function useUserProfile({ apiBase, userId, runTask, showToast }) {
  const [userWorkspace, setUserWorkspace] = useState(null);
  const [knowledgeDocs, setKnowledgeDocs] = useState([]);
  const [userRules, setUserRules] = useState([]);

  const load = useCallback(async () => {
    const user = encodeURIComponent(userId);
    const [workspace, docs, rules] = await Promise.all([
      requestJson(`${apiBase}/users/${user}/workspace`).catch(() => null),
      requestJson(`${apiBase}/knowledge/documents?user_id=${user}`).catch(() => []),
      requestJson(`${apiBase}/users/${user}/rules`).catch(() => []),
    ]);
    setUserWorkspace(workspace);
    setKnowledgeDocs(docs || []);
    setUserRules(rules || []);
  }, [apiBase, userId]);

  useEffect(() => {
    load();
  }, [load]);

  async function updateUserWorkspace(values) {
    await runTask("Saving profile", async () => {
      const workspace = await requestJson(`${apiBase}/users/${encodeURIComponent(userId)}/workspace`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: values.display_name || "Analyst",
          role: values.role || "data_analyst",
          metadata: values.metadata || {},
        }),
      });
      setUserWorkspace(workspace);
      showToast("Profile saved", "success");
    }, false);
  }

  async function uploadKnowledgeDocs(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return [];
    const uploaded = [];
    await runTask("Uploading requirement docs", async () => {
      for (const file of files) {
        const form = fileForm(file, "file");
        form.append("user_id", userId);
        uploaded.push(await requestJson(`${apiBase}/knowledge/documents`, { method: "POST", body: form }));
      }
      setKnowledgeDocs((current) => [...uploaded, ...current]);
      showToast(`Uploaded ${uploaded.length} requirement document(s)`, "success");
    }, false);
    return uploaded;
  }

  return { userWorkspace, knowledgeDocs, userRules, updateUserWorkspace, uploadKnowledgeDocs };
}
