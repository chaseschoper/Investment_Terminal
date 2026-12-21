import { useState } from "react";

export default function ResearchImage({ apiUrl, make, disabled = false, label = "Download PNG" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <span className="research-image-action">
    <button type="button" className="research-button research-image-button" disabled={disabled || busy}
      onClick={async () => {
        setBusy(true);
        setError("");
        try {
          const image = make();
          if (!image?.blocks?.length) throw new Error("There is no data to export yet.");
          const { downloadResearchImage } = await import("./renderResearchImage.js");
          await downloadResearchImage(apiUrl, image);
        } catch (failure) {
          setError(failure.message || "The image couldn’t be created. Try again.");
        } finally {
          setBusy(false);
        }
      }}>{busy ? "Creating image…" : label}</button>
    {error && <span role="alert" className="research-image-error">{error}</span>}
  </span>;
}
