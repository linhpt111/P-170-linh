/* Jupyter .ipynb export and import, so notebooks move to and from other tools. */

export function toIpynb(name, cells) {
  return JSON.stringify(
    {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        kernelspec: { name: "python3", display_name: "Python 3 (Pyodide)", language: "python" },
        language_info: { name: "python" },
        title: name,
      },
      cells: cells.map((cell) => {
        const source = splitLines(cell.source);
        if (cell.type === "markdown") return { cell_type: "markdown", id: cell.id, metadata: {}, source };
        return {
          cell_type: "code",
          id: cell.id,
          metadata: {},
          execution_count: cell.execution_count ?? null,
          source,
          outputs: (cell.outputs || []).map(toJupyterOutput).filter(Boolean),
        };
      }),
    },
    null,
    1,
  );
}

export function fromIpynb(text) {
  const notebook = JSON.parse(text);
  if (!Array.isArray(notebook.cells)) throw new Error("This file is not a Jupyter notebook.");
  return notebook.cells
    .filter((cell) => cell.cell_type === "code" || cell.cell_type === "markdown")
    .map((cell) => ({
      id: newCellId(),
      type: cell.cell_type,
      source: Array.isArray(cell.source) ? cell.source.join("") : String(cell.source || ""),
      outputs: [],
      execution_count: null,
    }));
}

export function newCellId() {
  return `c${Math.random().toString(36).slice(2, 10)}`;
}

function splitLines(text = "") {
  const lines = String(text).split("\n");
  return lines.map((line, index) => (index < lines.length - 1 ? `${line}\n` : line)).filter((line, index) => line || index === 0);
}

function toJupyterOutput(output) {
  if (output.type === "stream") return { output_type: "stream", name: output.name, text: splitLines(output.text) };
  if (output.type === "error") return { output_type: "error", ename: output.ename, evalue: output.evalue, traceback: splitLines(output.traceback || "") };
  if (output.type === "image") return { output_type: "display_data", metadata: {}, data: { "image/png": output.data } };
  if (output.type === "html") return { output_type: "display_data", metadata: {}, data: { "text/html": splitLines(output.html) } };
  if (output.type === "text") return { output_type: "display_data", metadata: {}, data: { "text/plain": splitLines(output.text) } };
  return null;
}
