export class LatestRequest {
  #generation = 0;
  start() {
    const generation = ++this.#generation;
    return () => generation === this.#generation;
  }
  cancel() {
    this.#generation++;
  }
}
