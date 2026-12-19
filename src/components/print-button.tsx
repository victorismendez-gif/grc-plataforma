"use client";
// Imprime la página; en el diálogo del navegador se elige «Guardar como PDF».
export default function PrintButton({ label = "Imprimir o guardar en PDF" }: { label?: string }) {
  return <button type="button" className="no-print" onClick={() => window.print()}>{label}</button>;
}
