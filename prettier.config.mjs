const config = {
  singleQuote: true,
  trailingComma: 'all',
  plugins: ['prettier-plugin-tailwindcss'],
  tailwindStylesheet: './apps/web/src/_app/styles/globals.css',
  tailwindFunctions: ['cn'],
};

export default config;
