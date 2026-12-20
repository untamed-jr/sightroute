import type { CameraType } from '@sightroute/core';

import type { notificationEn } from '../notifications';
import type { Shape } from '../localize';
import { navStrings } from '../nav';

export const notificationEs: Shape<typeof notificationEn> = {
  setting: 'Avisar en el Apple Watch y la pantalla de bloqueo',
  settingHint:
    'Con el teléfono bloqueado o Sightroute en segundo plano, cada aviso de cámara también aparece como notificación, que tu Apple Watch te marca en la muñeca. Se genera en este teléfono; no se envía nada a ningún lado.',
  deniedTitle: 'Las notificaciones están desactivadas para Sightroute',
  deniedBody:
    'Para recibir avisos de cámaras en tu Apple Watch y en la pantalla de bloqueo, permite las notificaciones de Sightroute en Ajustes.',
  openSettings: 'Abrir Ajustes',
  title: (type: CameraType) => `${navStrings.cameraNames[type]} más adelante`,
  body: (distance: string) => `En ${distance}`,
};
