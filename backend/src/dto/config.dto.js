// Lista blanca: lo que no esté aquí (llaves privadas, tokens) nunca sale en una respuesta.
const PUBLIC_CONFIG_FIELDS = [
  'id', 'restaurantName', 'logoUrl', 'heroImageUrl', 'primaryColor', 'secondaryColor',
  'phone', 'whatsapp', 'address', 'email', 'facebookUrl', 'instagramUrl',
  'openingHours', 'businessHours', 'acceptsScheduledOrders', 'leadTimeMinutes',
  'deliveryFee', 'deliveryZones', 'storeLatitude', 'storeLongitude', 'deliveryModes', 'coupons', 'paymentMethods', 'wompiPublicKey',
  'loyaltyProgram', 'businessType', 'businessLabel', 'catalogLabel', 'orderLabel', 'productLabel', 'fulfillmentLabel', 'showTableNumber', 'showKitchenPanel',
];

export const toPublicConfig = (config) => {
  if (!config) return config;
  return Object.fromEntries(PUBLIC_CONFIG_FIELDS.filter((key) => key in config).map((key) => [key, config[key]]));
};
