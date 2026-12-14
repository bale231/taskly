import { NativeModule, requireNativeModule } from 'expo';

declare class KeyboardAccessoryModule extends NativeModule {
  /** Aggiunge a ogni campo di testo la barra nativa con il tasto «chiudi tastiera». Idempotente. */
  install(): void;
}

export default requireNativeModule<KeyboardAccessoryModule>('KeyboardAccessory');
