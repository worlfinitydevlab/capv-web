import React from "react";

// Bandeau d'erreur affiche quand une lecture de chiffres a echoue (aucun faux total n'est montre a la place).
export default function BandeauLecture({ erreur, onRetry }) {
  if (!erreur) return null;
  return (
    <div className="login-error" style={{ marginBottom: "16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
      <span>{erreur}</span>
      {onRetry && <button className="btn-sm btn-gray-cancel" onClick={onRetry}>Réessayer</button>}
    </div>
  );
}
