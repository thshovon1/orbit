declare module "android-fastboot" {
  export interface CommandResponse {
    text: string;
    dataSize?: string;
  }
  export type ReconnectCallback = () => void;
  export type FactoryProgressCallback = (action: string, item: string, progress: number) => void;
  export class FastbootError extends Error {
    status: string;
    bootloaderMessage: string;
  }
  export class UsbError extends Error {}
  export class TimeoutError extends Error {}
  export const USER_ACTION_MAP: Record<string, string>;
  export function setDebugLevel(level: number): void;
  export function configureZip(cfg: Record<string, unknown>): void;
  export class FastbootDevice {
    device: USBDevice | null;
    _registeredUsbListeners: boolean;
    _connectResolve: ((v: unknown) => void) | null;
    _disconnectResolve: ((v: unknown) => void) | null;
    _validateAndConnectDevice(): Promise<void>;
    readonly isConnected: boolean;
    connect(): Promise<void>;
    waitForDisconnect(): Promise<void>;
    waitForConnect(onReconnect?: ReconnectCallback): Promise<void>;
    runCommand(command: string): Promise<CommandResponse>;
    getVariable(name: string): Promise<string | null>;
    reboot(target?: string, wait?: boolean, onReconnect?: ReconnectCallback): Promise<void>;
    flashBlob(partition: string, blob: Blob, onProgress?: (p: number) => void): Promise<void>;
    bootBlob(blob: Blob, onProgress?: (p: number) => void): Promise<void>;
    flashFactoryZip(blob: Blob, wipe: boolean, onReconnect: ReconnectCallback, onProgress?: FactoryProgressCallback): Promise<void>;
  }
}
