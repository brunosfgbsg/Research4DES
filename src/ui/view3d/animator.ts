/**
 * Controla a animação: corre o motor aos poucos e segue onde está cada entidade.
 * Não sabe nada de Three.js: devolve posições lógicas que a cena converte em 3D.
 */
import { Simulation, type Model, type TraceEvent } from '../../engine';

export type EntityPlace =
  | { kind: 'at'; obj: string }
  | { kind: 'queue'; obj: string }
  | { kind: 'service'; obj: string; since: number }
  | { kind: 'transit'; from: string; to: string; t0: number; t1: number };

export class Animator {
  sim: Simulation;
  time = 0;
  /** Unidades de tempo simulado por segundo real. */
  speed = 2;
  playing = false;
  error: string | null = null;
  readonly entities = new Map<number, EntityPlace>();
  /** Figura (atributo Figura) de cada entidade, atualizada a cada acontecimento. */
  readonly pictures = new Map<number, number>();
  private seed: number;

  constructor(
    private model: Model,
    seed = 1,
  ) {
    this.seed = seed;
    this.sim = this.makeSim();
  }

  private makeSim(): Simulation {
    this.entities.clear();
    this.pictures.clear();
    this.time = 0;
    this.error = null;
    try {
      const sim = new Simulation(this.model, { seed: this.seed, trace: (e) => this.onTrace(e) });
      sim.start(0);
      return sim;
    } catch (e) {
      this.error = (e as Error).message;
      this.playing = false;
      // simulação vazia para não rebentar a cena
      return new Simulation(
        { format: 'research4des-model', formatVersion: 1, name: '', objects: [], links: [] },
        { seed: this.seed },
      );
    }
  }

  reset(model?: Model): void {
    if (model) this.model = model;
    this.sim = this.makeSim();
  }

  /** Avança a animação dt segundos reais. */
  tick(dt: number): void {
    if (!this.playing || this.error) return;
    this.time += dt * this.speed;
    try {
      this.sim.advanceTo(this.time);
    } catch (e) {
      this.error = (e as Error).message;
      this.playing = false;
    }
  }

  private onTrace(e: TraceEvent): void {
    if (e.entity === undefined) return;
    if (e.picture !== undefined) this.pictures.set(e.entity, e.picture);
    switch (e.kind) {
      case 'create':
      case 'enter':
        this.entities.set(e.entity, { kind: 'at', obj: e.object });
        break;
      case 'queue':
        this.entities.set(e.entity, { kind: 'queue', obj: e.object });
        break;
      case 'seize':
        this.entities.set(e.entity, { kind: 'service', obj: e.object, since: e.time });
        break;
      case 'leave':
        if (e.to !== undefined && e.arrive !== undefined && e.arrive > e.time) {
          this.entities.set(e.entity, { kind: 'transit', from: e.object, to: e.to, t0: e.time, t1: e.arrive });
        }
        break;
      case 'destroy':
      case 'join':
        this.entities.delete(e.entity);
        this.pictures.delete(e.entity);
        break;
    }
  }
}
