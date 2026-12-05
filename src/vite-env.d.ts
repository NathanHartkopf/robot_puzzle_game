/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_LIVE_CAM_URL?: string;
  /** Sense motor bridge, e.g. http://192.168.4.44:81/drive */
  readonly VITE_ROBOT_DRIVE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
