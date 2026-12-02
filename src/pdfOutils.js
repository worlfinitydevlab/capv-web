// jspdf et html2canvas (environ 350 Ko compresses) ne sont telecharges qu'au moment ou l'on cree un PDF, plus au demarrage des pages de caisse.
export async function chargerPdf() {
  const [h, p] = await Promise.all([import("html2canvas"), import("jspdf")]);
  return { html2canvas: h.default, jsPDF: p.jsPDF };
}
