import type { Catalog } from '@/shared/lib/i18n';
import { appName } from '@/shared/config';

export const metadataCopy = {
  purchases: [
    `Мои покупки — ${appName}`,
    `My purchases — ${appName}`,
    `Mis compras — ${appName}`,
    `Minhas compras — ${appName}`,
  ],
  buy: [
    `Купить главы — ${appName}`,
    `Buy chapters — ${appName}`,
    `Comprar capítulos — ${appName}`,
    `Comprar capítulos — ${appName}`,
  ],
  home: [
    `Читать и создавать истории — ${appName}`,
    `Read and create stories — ${appName}`,
    `Leer y crear historias — ${appName}`,
    `Ler e criar histórias — ${appName}`,
  ],
  description: [
    'Пространство для чтения и создания историй',
    'A space to read and create stories',
    'Un espacio para leer y crear historias',
    'Um espaço para ler e criar histórias',
  ],
  library: [
    `Читать фанфики — ${appName}`,
    `Read fanfiction — ${appName}`,
    `Leer fanfics — ${appName}`,
    `Ler fanfics — ${appName}`,
  ],
  libraryDescription: [
    `Библиотека ${appName}: выбирай истории по фандомам, меткам и языкам и читай главы онлайн.`,
    `The ${appName} public library: discover stories by fandom, tags and language, and read chapters online.`,
    `La biblioteca pública de ${appName}: descubre historias por fandom, etiquetas e idioma y lee capítulos en línea.`,
    `A biblioteca pública do ${appName}: encontre histórias por fandom, tags e idioma e leia capítulos online.`,
  ],
  homeDescription: [
    `Читай истории в библиотеке ${appName} и узнай, как создать свою.`,
    `Read public stories in the ${appName} library and explore the possibilities for creating your own narratives.`,
    `Lee historias públicas en la biblioteca de ${appName} y descubre las posibilidades de crear tus propias tramas.`,
    `Leia histórias públicas na biblioteca do ${appName} e conheça as possibilidades de criar suas próprias tramas.`,
  ],
  uiKit: [
    `Витрина компонентов — ${appName}`,
    `Component showcase — ${appName}`,
    `Galería de componentes — ${appName}`,
    `Mostruário de componentes — ${appName}`,
  ],
  myStories: [
    `Мои истории — ${appName}`,
    `My stories — ${appName}`,
    `Mis historias — ${appName}`,
    `Minhas histórias — ${appName}`,
  ],
  create: [
    `Создать историю — ${appName}`,
    `Create story — ${appName}`,
    `Crear historia — ${appName}`,
    `Criar história — ${appName}`,
  ],
  reader: [
    `Читать историю — ${appName}`,
    `Read story — ${appName}`,
    `Leer historia — ${appName}`,
    `Ler história — ${appName}`,
  ],
  preview: [
    `История — демонстрация — ${appName}`,
    `Story — demo — ${appName}`,
    `Historia — demo — ${appName}`,
    `História — demonstração — ${appName}`,
  ],
} satisfies Catalog;
