'use client';

import dynamic from 'next/dynamic';

// Сервер проверяет доступ к деморежиму. Клиентская граница отделяет его код
// от начальной загрузки обычных страниц, использующих те же маршруты.
export const PreviewCreationPage = dynamic(() =>
  import('./preview-creation-page').then(
    (module) => module.PreviewCreationPage,
  ),
);

export const PreviewReaderPage = dynamic(() =>
  import('./preview-reader-page').then((module) => module.PreviewReaderPage),
);

export const PreviewMyStoriesPage = dynamic(() =>
  import('./preview-my-stories-page').then(
    (module) => module.PreviewMyStoriesPage,
  ),
);
