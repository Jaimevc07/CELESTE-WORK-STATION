import { fileIconUrl } from "./symbols";

export function fileIcon(name: string) {
  return <img className="ficon sym" src={fileIconUrl(name)} alt="" draggable={false} />;
}
