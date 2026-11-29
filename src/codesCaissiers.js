import { useState, useEffect } from "react";
import { getAuthedClient } from "./supabaseClient.js";

// Codes des caissiers pour les recus : { user_uuid: "C01" }, lus dans la table users (champ code_caissier).
// Lecture jamais bloquante : si elle echoue (droits, reseau), le recu affiche le nom du caissier a la place du code.
export function useCodesCaissiers(token) {
  const [codes, setCodes] = useState({});
  useEffect(() => {
    if (!token) return undefined;
    let vivant = true;
    (async () => {
      try {
        const { data } = await getAuthedClient(token).from("users").select("id, code_caissier").not("code_caissier", "is", null);
        if (!vivant || !Array.isArray(data)) return;
        const m = {};
        data.forEach((u) => { const c = String(u.code_caissier == null ? "" : u.code_caissier).trim(); if (c) m[u.id] = c; });
        setCodes(m);
      } catch (e) { /* le nom du caissier sert de secours */ }
    })();
    return () => { vivant = false; };
  }, [token]);
  return codes;
}
