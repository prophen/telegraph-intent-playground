const config = {
  allowedDevOrigins: process.env.APP_ORIGIN
    ? [new URL(process.env.APP_ORIGIN).hostname]
    : [],
  devIndicators: false,
  poweredByHeader: false,
};
export default config;
