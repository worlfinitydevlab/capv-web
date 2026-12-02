import React, { useSyncExternalStore } from "react";
import { reseauLent, abonnerReseau } from "./reseau.js";

// Petit message en bas a gauche quand le serveur met plus de 4 secondes a repondre : on sait que c'est la connexion, pas le site.
export default function IndicateurReseau() {
  const lente = useSyncExternalStore(abonnerReseau, reseauLent, () => false);
  if (!lente) return null;
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", left: "14px", bottom: "14px", zIndex: 9999, background: "rgba(30,42,120,0.94)", color: "#fff", padding: "9px 14px", borderRadius: "10px", fontSize: "13px", boxShadow: "0 4px 16px rgba(0,0,0,0.25)", maxWidth: "320px" }}>
      Connexion lente : le serveur repond doucement, patientez...
    </div>
  );
}
