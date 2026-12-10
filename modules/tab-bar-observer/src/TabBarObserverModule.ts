import { NativeModule, requireNativeModule } from 'expo';

declare class TabBarObserverModule extends NativeModule<{ onMinimizedChange: (e: { minimized: boolean }) => void }> {
  start(): void;
  stop(): void;
  isMinimized(): boolean;
  /** Riporta in cima (titolo grande compreso) lo scroll in primo piano. */
  scrollToTop(): void;
  /** Frame reali [x,y,w,h] dei pulsanti a destra dell'intestazione, dal più a destra. */
  headerButtonFrames(): number[][];
  /** Frame [x,y,w,h] di una vista React (per tag) in coordinate finestra, o null. */
  viewFrameInWindow(tag: number): number[] | null;
}

export default requireNativeModule<TabBarObserverModule>('TabBarObserver');
