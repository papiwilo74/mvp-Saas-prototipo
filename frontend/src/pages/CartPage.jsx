import { Clock3, CreditCard, MapPinned, ShieldCheck, Star, Ticket, QrCode, Smartphone, Banknote, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CartItem } from '../components/cart/CartItem';
import { EmptyState } from '../components/ui/EmptyState';
import { SEOHead } from '../components/seo/SEOHead';
import { env } from '../config/env';
import { useCart } from '../context/CartContext';
import { useRestaurantConfig } from '../context/RestaurantConfigContext';
import { api } from '../services/api';
import { formatCurrency, formatDate } from '../utils/formatters';
import { isValidColombianPhone } from '../utils/validators';
import { buildWhatsAppOrderUrl } from '../utils/whatsappOrder';
import { DeliveryMap } from '../components/ui/DeliveryMap';

const SAVED_CUSTOMER_PROFILE_KEY = 'orderflow_saved_customer';
const SAVED_LOCATION_KEY = 'orderflow_saved_location';
const LEGACY_STORAGE_KEY = `ff_customer:${env.restaurantSlug}`;

const loadSavedCustomer = () => {
  try {
    const stored = localStorage.getItem(SAVED_CUSTOMER_PROFILE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    return stored ? JSON.parse(stored) : { name: '', phone: '', address: '', email: '' };
  } catch {
    return { name: '', phone: '', address: '', email: '' };
  }
};

const loadSavedLocation = () => {
  try {
    const stored = localStorage.getItem(SAVED_LOCATION_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
};

export function CartPage() {
  const navigate = useNavigate();
  const { items, total, updateQuantity, clearCart, stockWarning } = useCart();
  const { config, labels, activeSlug } = useRestaurantConfig();
  const currentSlug = activeSlug || config.slug || env.restaurantSlug;
  const pendingOrder = useRef({ key: '', id: '' });
  const [customer, setCustomer] = useState(loadSavedCustomer);
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(config.paymentMethods?.includes('WOMPI') ? 'WOMPI' : (config.paymentMethods?.[0] || 'CASH'));
  const [couponCode, setCouponCode] = useState('');
  const [deliveryZoneName, setDeliveryZoneName] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState(loadSavedLocation);
  const [fulfillmentMode, setFulfillmentMode] = useState('DELIVERY');
  const [scheduledFor, setScheduledFor] = useState('');
  const [tableNumber, setTableNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [pointsToRedeem, setPointsToRedeem] = useState(0);

  const paymentMethods = [['CASH', 'Efectivo'], ['NEQUI', 'Nequi'], ['CARD', 'Tarjeta'], ['WOMPI', 'Pago en linea']]
    .filter(([value]) => (config.paymentMethods || ['CASH', 'NEQUI', 'CARD']).includes(value));
  const activeZones = (config.deliveryZones || []).filter((zone) => zone.isActive !== false);
  const storeCoordinates = config.storeCoordinates || (
    config.storeLatitude != null && config.storeLongitude != null
      ? { latitude: Number(config.storeLatitude), longitude: Number(config.storeLongitude) }
      : null
  );
  const distanceKm = deliveryLocation && storeCoordinates
    ? 6371 * 2 * Math.asin(Math.sqrt(
      Math.sin(((deliveryLocation.latitude - storeCoordinates.latitude) * Math.PI / 180) / 2) ** 2
      + Math.cos(storeCoordinates.latitude * Math.PI / 180) * Math.cos(deliveryLocation.latitude * Math.PI / 180)
      * Math.sin(((deliveryLocation.longitude - storeCoordinates.longitude) * Math.PI / 180) / 2) ** 2
    )) : null;
  const distanceZone = distanceKm === null ? null : activeZones
    .filter((zone) => Number.isFinite(Number(zone.maxKm)) && Number(zone.maxKm) >= distanceKm)
    .sort((a, b) => Number(a.maxKm) - Number(b.maxKm))[0];
  const effectiveZone = deliveryLocation ? distanceZone : null;
  const deliveryUnavailable = fulfillmentMode === 'DELIVERY' && Boolean(deliveryLocation) && !distanceZone;
  const deliveryFee = fulfillmentMode === 'PICKUP' || !deliveryLocation
    ? 0
    : Number(effectiveZone?.fee ?? config.deliveryFee ?? 0);
  useEffect(() => {
    // Synchronizes the user-selected zone with the closest calculated delivery zone.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (distanceZone && distanceZone.name !== deliveryZoneName) setDeliveryZoneName(distanceZone.name);
  }, [distanceZone, deliveryZoneName]);
  const activeCoupons = (config.coupons || []).filter((coupon) => coupon.isActive !== false);
  const selectedCoupon = activeCoupons.find((coupon) => coupon.code?.toLowerCase() === couponCode.trim().toLowerCase());
  const discountAmount = selectedCoupon?.discountType === 'PERCENTAGE'
    ? total * (Number(selectedCoupon.discountValue || 0) / 100)
    : Number(selectedCoupon?.discountValue || 0);
  const loyalty = config.loyaltyProgram;
  const pointsDiscount = loyalty?.enabled ? pointsToRedeem * (loyalty.pointsValue || 10) : 0;
  const totalWithExtras = Math.max(0, total + deliveryFee - (selectedCoupon ? discountAmount : 0) - pointsDiscount);
  const subtotal = total;
  const scheduledPreview = scheduledFor ? formatDate(scheduledFor) : '';
  const loyaltyEnabled = loyalty?.enabled && (loyalty.estimatedPoints > 0 || true);

  const handleSelectLocation = (loc) => {
    setDeliveryLocation(loc);
    try {
      if (loc) {
        localStorage.setItem(SAVED_LOCATION_KEY, JSON.stringify(loc));
      } else {
        localStorage.removeItem(SAVED_LOCATION_KEY);
      }
    } catch {
      // Ignorar errores de acceso a localStorage en modo incognito
    }
  };

  const updateCustomer = (field, value) => {
    const updated = { ...customer, [field]: value };
    setCustomer(updated);
    try {
      localStorage.setItem(SAVED_CUSTOMER_PROFILE_KEY, JSON.stringify(updated));
      localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignorar errores de acceso a localStorage en modo incognito
    }
  };

  const clearSavedData = () => {
    const empty = { name: '', phone: '', address: '', email: '' };
    setCustomer(empty);
    setDeliveryLocation(null);
    setDeliveryZoneName('');
    try {
      localStorage.removeItem(SAVED_CUSTOMER_PROFILE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      localStorage.removeItem(SAVED_LOCATION_KEY);
    } catch {
      // Ignorar errores de acceso a localStorage en modo incognito
    }
  };

  const validateField = (field, value) => {
    const errs = { ...fieldErrors };
    if (field === 'name') {
      if (!value.trim() || value.trim().length < 2) errs.name = true; else delete errs.name;
    }
    if (field === 'phone') {
      if (!value.trim()) { errs.phone = true; setPhoneError(''); } else if (!isValidColombianPhone(value)) { errs.phone = true; setPhoneError('Ingresa un numero colombiano valido (ej: 3001234567)'); } else { delete errs.phone; setPhoneError(''); }
    }
    if (field === 'address') {
      if (!value.trim()) {
        errs.address = true;
        setDeliveryLocation(null);
        setDeliveryZoneName('');
        try {
          localStorage.removeItem(SAVED_LOCATION_KEY);
        } catch {
          // Ignorar errores de acceso a localStorage en modo incognito
        }
      } else {
        delete errs.address;
      }
    }
    setFieldErrors(errs);
  };

  const validateForm = () => {
    const errors = {};
    if (!customer.name.trim() || customer.name.trim().length < 2) errors.name = true;
    if (!customer.phone.trim()) errors.phone = true;
    if (customer.phone.trim() && !isValidColombianPhone(customer.phone)) {
      setPhoneError('Ingresa un numero colombiano valido (ej: 3001234567)');
      errors.phone = true;
    } else {
      setPhoneError('');
    }
    if (fulfillmentMode === 'DELIVERY' && !customer.address.trim()) errors.address = true;
    if (fulfillmentMode === 'DELIVERY' && !deliveryLocation) {
      setError('Selecciona tu ubicación en el mapa para calcular el costo del domicilio.');
      return false;
    }
    if (deliveryUnavailable) {
      setError('Esta dirección está fuera del área de domicilio. Elige otra dirección o selecciona retiro en tienda.');
      return false;
    }
    if (items.some((item) => item.product.trackStock && item.quantity > (item.product.stock || 0))) {
      setError(`Algunos productos exceden el stock disponible. Revisa las cantidades.`);
      return false;
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const submitOrder = async (event) => {
    event.preventDefault();
    if (!validateForm()) return;

    setSubmitting(true);
    setError('');

    try {
      const payload = {
        restaurantSlug: currentSlug,
        paymentMethod,
        customer: {
          ...customer,
          email: customer.email?.trim() || undefined
        },
        notes,
        couponCode: couponCode.trim() || undefined,
        deliveryZoneName: deliveryZoneName || undefined,
        customerLatitude: deliveryLocation?.latitude,
        customerLongitude: deliveryLocation?.longitude,
        fulfillmentMode,
        scheduledFor: scheduledFor || undefined,
        pointsRedeemed: loyaltyEnabled ? pointsToRedeem : 0,
        tableNumber: labels.showTableNumber && tableNumber ? Number(tableNumber) : undefined,
        items: items.map((item) => ({ productId: item.product.id, quantity: item.quantity }))
      };

      if (paymentMethod === 'WOMPI' && config.wompiPublicKey) {
        // Si falla el enlace y se reintenta, se reutiliza el mismo pedido.
        const key = JSON.stringify(payload);
        if (pendingOrder.current.key !== key) {
          const { data } = await api.post('/orders', payload);
          pendingOrder.current = { key, id: data.order.id, data };
        }
        const { data: paymentData } = await api.post('/payments/create-link', { orderId: pendingOrder.current.id });
        clearCart();
        // Al volver de la pasarela, la pantalla final necesita saber qué pedido era.
        const { data: created } = pendingOrder.current;
        try {
          sessionStorage.setItem('last_order_details', JSON.stringify({ order: created.order, pointsEarned: created.earnedPoints }));
        } catch {
          // ignore storage quota errors
        }
        window.location.href = paymentData.paymentUrl;
        return;
      }

      const { data } = await api.post('/orders', payload);
      const whatsappUrl = buildWhatsAppOrderUrl({ order: data.order, config });

      if (loyaltyEnabled && data.earnedPoints > 0) {
        setError('');
      }

      clearCart();
      const successPayload = { order: data.order, whatsappUrl, pointsEarned: data.earnedPoints };
      try {
        sessionStorage.setItem('last_order_details', JSON.stringify(successPayload));
      } catch {
        // ignore storage quota errors
      }
      const tenantQuery = currentSlug ? `?restaurant=${encodeURIComponent(currentSlug)}` : '';
      navigate(`/checkout/success${tenantQuery}`, { state: successPayload });
    } catch (requestError) {
      setError(requestError.response?.data?.message || `No pudimos crear tu ${labels.orderLabel}. Intenta nuevamente.`);
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    const tenantQuery = currentSlug ? `?restaurant=${encodeURIComponent(currentSlug)}` : '';
    return (
      <div className="container-page py-10">
        <EmptyState
          title="Tu carrito esta vacio"
          description={`Agrega productos del ${labels.catalogLabel.toLowerCase()} para crear tu ${labels.orderLabel}. No necesitas crear cuenta.`}
          action={<Link to={`/menu${tenantQuery}`} className="btn-primary">Ver {labels.catalogLabel.toLowerCase()}</Link>}
        />
      </div>
    );
  }

  return (
    <div className="container-page grid gap-6 py-5 md:gap-8 md:py-10 lg:grid-cols-[1fr_420px]">
      <SEOHead title="Carrito" description={`Revisa tu ${labels.orderLabel} antes de confirmar.`} />
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="badge-chip">Checkout directo</span>
            <h1 className="mt-3 text-3xl font-black tracking-tight">Tu {labels.orderLabel} esta casi listo</h1>
            <p className="mt-2 text-sm leading-6 text-stone-600">Completa tus datos y confirma. La {labels.businessLabel} recibe tu {labels.orderLabel} al instante en su panel.</p>
          </div>
          <div className="grid gap-2 sm:max-w-[220px]">
            <div className="safe-panel p-3">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-stone-500">Entrega</p>
              <p className="mt-1 text-sm font-black">{distanceZone?.name || (fulfillmentMode === 'PICKUP' ? 'Retiro en tienda' : 'Selecciona dirección')}</p>
            </div>
          </div>
        </div>
        {stockWarning && (
          <div className="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">{stockWarning}</div>
        )}
        <div className="mt-5">
          {items.map((item) => (
            <CartItem key={item.product.id} item={item} onQuantityChange={updateQuantity} />
          ))}
        </div>
      </section>

      <form onSubmit={submitOrder} className="glass-panel h-fit p-5 sm:p-6">
        <h2 className="text-2xl font-black tracking-tight">Datos de tu {labels.orderLabel}</h2>
        <div className="mt-5 space-y-4">
          {(customer.name?.trim() || customer.phone?.trim() || customer.address?.trim()) && (
            <div className="flex items-center justify-between rounded-xl bg-amber-50/90 border border-amber-200/80 px-3.5 py-2.5 text-xs text-amber-950">
              <span className="flex items-center gap-1.5 font-medium">
                <Zap size={14} className="text-amber-600 shrink-0" />
                <span>Tus datos fueron cargados automáticamente</span>
              </span>
              <button
                type="button"
                onClick={clearSavedData}
                className="font-bold text-amber-800 hover:text-amber-950 underline ml-2"
              >
                Limpiar datos
              </button>
            </div>
          )}
          <label className="block space-y-1">
            <span className="label">Nombre {fieldErrors.name && <span className="text-red-500">*</span>}</span>
            <input name="customerName" className={`input ${fieldErrors.name ? 'border-red-400 ring-2 ring-red-100' : ''}`} required value={customer.name} onChange={(event) => updateCustomer('name', event.target.value)} onBlur={(event) => validateField('name', event.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="label">Telefono / WhatsApp {fieldErrors.phone && <span className="text-red-500">*</span>}</span>
            <input name="customerPhone" className={`input ${fieldErrors.phone || phoneError ? 'border-red-400 ring-2 ring-red-100' : ''}`} required value={customer.phone} onChange={(event) => updateCustomer('phone', event.target.value)} onBlur={(event) => validateField('phone', event.target.value)} placeholder="3001234567" />
            {phoneError && <p className="text-xs font-semibold text-red-600">{phoneError}</p>}
          </label>
          <label className="block space-y-1">
            <span className="label">Tipo de entrega</span>
            <select className="input" value={fulfillmentMode} onChange={(event) => setFulfillmentMode(event.target.value)}>
              {(config.deliveryModes || ['DELIVERY', 'PICKUP']).map((mode) => <option key={mode} value={mode}>{mode === 'PICKUP' ? 'Recoger en tienda' : 'Domicilio'}</option>)}
            </select>
            {fulfillmentMode === 'DELIVERY' && <span className="label">Direccion de {labels.fulfillmentLabel} {fieldErrors.address && <span className="text-red-500">*</span>}</span>}
            {fulfillmentMode === 'DELIVERY' && <>
              <input name="customerAddress" className={`input ${fieldErrors.address ? 'border-red-400 ring-2 ring-red-100' : ''}`} required value={customer.address} onChange={(event) => updateCustomer('address', event.target.value)} onBlur={(event) => validateField('address', event.target.value)} placeholder="Cra 1 #2-34" />
              <DeliveryMap
                address={customer.address}
                initialCenter={
                  deliveryLocation
                    ? [deliveryLocation.longitude, deliveryLocation.latitude]
                    : storeCoordinates
                    ? [storeCoordinates.longitude, storeCoordinates.latitude]
                    : null
                }
                onSelect={(location) => handleSelectLocation(location)}
              />
              {deliveryLocation && <p className="mt-2 text-xs text-stone-500">Ubicación seleccionada: {deliveryLocation.latitude.toFixed(5)}, {deliveryLocation.longitude.toFixed(5)}</p>}
              {storeCoordinates && (
                <div className="mt-2.5 rounded-xl border border-stone-200 bg-stone-50/80 p-2.5 text-xs">
                  <p className="font-bold text-stone-700 mb-1.5 flex items-center gap-1.5">
                    <MapPinned size={14} className="text-primary-600" />
                    Probar puntos de entrega en Barranquilla (Simulación rápida):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Cra 44 #54-20, Barrio Boston, Barranquilla');
                        handleSelectLocation({ latitude: 10.9905, longitude: -74.7905 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Boston (~0.6 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Cra 51B #76-12, Alto Prado, Barranquilla');
                        handleSelectLocation({ latitude: 11.0042, longitude: -74.8095 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Alto Prado (~2.0 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Calle 78 #53-55, Villa Country, Barranquilla');
                        handleSelectLocation({ latitude: 11.0078, longitude: -74.8142 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Villa Country (~2.6 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Calle 98 #51B-10, Buenavista, Barranquilla');
                        handleSelectLocation({ latitude: 11.0185, longitude: -74.8290 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Buenavista (~4.6 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Cra 51B km 5, Villa Campestre, Puerto Colombia');
                        handleSelectLocation({ latitude: 11.0320, longitude: -74.8560 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Villa Campestre (~8.0 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Plaza Principal de Soledad, Atlántico');
                        handleSelectLocation({ latitude: 10.9160, longitude: -74.7640 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Soledad (~9.3 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Plaza Central de Galapa, Atlántico');
                        handleSelectLocation({ latitude: 10.8950, longitude: -74.8850 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-100 transition-colors"
                    >
                      Galapa (~14.8 km)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateCustomer('address', 'Malecón de Puerto Colombia, Atlántico');
                        handleSelectLocation({ latitude: 11.0200, longitude: -74.9600 });
                      }}
                      className="rounded-lg bg-white px-2 py-1 font-medium text-red-700 shadow-sm border border-red-200 hover:bg-red-50 transition-colors"
                    >
                      Puerto Colombia (~18 km - Fuera)
                    </button>
                  </div>
                </div>
              )}
            </>}
          </label>
          {labels.showTableNumber ? (
            <label className="block space-y-1">
              <span className="label">Numero de mesa (opcional)</span>
              <div className="relative">
                <QrCode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                <input className="input pl-10" type="number" min="1" value={tableNumber} onChange={(e) => setTableNumber(e.target.value)} placeholder="Ej: 5" />
              </div>
            </label>
          ) : null}
          <label className="block space-y-1">
            <span className="label flex items-center justify-between">
              <span>Correo electrónico (opcional)</span>
              <span className="text-[11px] font-normal text-stone-400">Para recibir confirmación</span>
            </span>
            <input
              name="customerEmail"
              className="input"
              type="email"
              value={customer.email}
              onChange={(event) => updateCustomer('email', event.target.value)}
              placeholder="ejemplo@correo.com"
            />
          </label>
          {fulfillmentMode === 'DELIVERY' && activeZones.length && deliveryLocation ? (
            <div className="rounded-xl border p-3.5">
              {distanceZone ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <MapPinned size={16} className="shrink-0 text-emerald-600" />
                    <div>
                      <p className="text-sm font-black text-stone-900">{distanceZone.name}</p>
                      <p className="text-xs text-stone-500">
                        {distanceKm !== null ? `${distanceKm.toFixed(1)} km` : ''}{distanceZone.estimatedMinutes ? ` · ~${distanceZone.estimatedMinutes} min` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-black text-emerald-700">{formatCurrency(distanceZone.fee || 0)}</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-red-600">
                  <MapPinned size={16} className="shrink-0" />
                  <p className="text-sm font-semibold">Esta dirección está fuera del área de cobertura</p>
                </div>
              )}
            </div>
          ) : null}
          {config.acceptsScheduledOrders ? (
            <label className="block space-y-1">
              <span className="label">Programar {labels.orderLabel}</span>
              <input className="input" type="datetime-local" value={scheduledFor} onChange={(event) => setScheduledFor(event.target.value)} />
            </label>
          ) : null}
          {loyaltyEnabled && (
            <div className="safe-panel p-4">
              <div className="flex items-start gap-3">
                <Star className="mt-0.5 text-amber-500" size={18} />
                <div>
                  <p className="text-sm font-black">Puntos disponibles: {loyalty.estimatedPoints || 0}</p>
                  <p className="mt-1 text-sm text-stone-600">Cada punto vale {formatCurrency(loyalty.pointsValue || 10)}. Ganas {Math.floor(total * (loyalty.pointsPerPeso || 0.01))} puntos en esta {labels.orderLabel}.</p>
                  <div className="mt-3 flex items-center gap-3">
                    <input
                      type="range"
                      min="0"
                      max={loyalty.estimatedPoints || 0}
                      value={pointsToRedeem}
                      onChange={(e) => setPointsToRedeem(Number(e.target.value))}
                      className="flex-1 accent-amber-500"
                    />
                    <span className="text-sm font-black">{pointsToRedeem} pts = {formatCurrency(pointsToRedeem * (loyalty.pointsValue || 10))}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
          {activeCoupons.length ? (
            <label className="block space-y-1">
              <span className="label">Cupon</span>
              <input className="input" value={couponCode} onChange={(event) => setCouponCode(event.target.value.toUpperCase())} placeholder="Ej: BIENVENIDA10" />
            </label>
          ) : null}
          <label className="block space-y-1">
            <span className="label">Notas</span>
            <textarea className="input min-h-24" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          <div>
            <p className="label mb-2">Método de pago</p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {paymentMethods.map(([value, label]) => {
                const isSelected = paymentMethod === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setPaymentMethod(value)}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all ${
                      isSelected
                        ? 'border-stone-950 bg-stone-950 text-white shadow-md ring-2 ring-stone-950/20'
                        : 'border-stone-200 bg-white text-stone-800 hover:border-stone-400'
                    } ${value === 'WOMPI' ? 'sm:col-span-2' : ''}`}
                  >
                    <div
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-colors ${
                        isSelected 
                          ? value === 'NEQUI' ? 'bg-purple-600 text-white' : value === 'CASH' ? 'bg-emerald-600 text-white' : 'bg-white/20 text-white'
                          : value === 'NEQUI' ? 'bg-purple-50 text-purple-600 border border-purple-200' : value === 'CASH' ? 'bg-emerald-50 text-emerald-600 border border-emerald-200' : 'bg-stone-100 text-stone-700'
                      }`}
                    >
                      {value === 'NEQUI' && <Smartphone size={20} className={isSelected ? 'text-white' : 'text-purple-600'} />}
                      {value === 'CASH' && <Banknote size={20} className={isSelected ? 'text-white' : 'text-emerald-600'} />}
                      {value === 'CARD' && <CreditCard size={20} className={isSelected ? 'text-white' : 'text-blue-600'} />}
                      {value === 'WOMPI' && <CreditCard size={20} className={isSelected ? 'text-white' : 'text-amber-500'} />}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-black">{label}</p>
                        {value === 'NEQUI' && (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isSelected ? 'bg-purple-500/30 text-purple-200' : 'bg-purple-100 text-purple-700'
                          }`}>
                            Transferencia / QR
                          </span>
                        )}
                        {value === 'CASH' && (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isSelected ? 'bg-emerald-500/30 text-emerald-200' : 'bg-emerald-100 text-emerald-700'
                          }`}>
                            Contra entrega
                          </span>
                        )}
                        {value === 'WOMPI' && (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isSelected ? 'bg-amber-500/30 text-amber-200' : 'bg-amber-100 text-amber-800'
                          }`}>
                            Nequi / PSE / Tarjeta
                          </span>
                        )}
                      </div>
                      <p className={`mt-0.5 text-xs ${isSelected ? 'text-stone-300' : 'text-stone-500'}`}>
                        {value === 'NEQUI' && `Paga transfiriendo al número Nequi de la ${labels.businessLabel}.`}
                        {value === 'CASH' && `Pagas en efectivo al recibir tu ${labels.orderLabel} o en caja.`}
                        {value === 'CARD' && 'Datáfono o tarjeta al momento de la entrega.'}
                        {value === 'WOMPI' && 'Pago automático en línea con confirmación inmediata.'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {paymentMethod === 'NEQUI' && (
              <div className="mt-3 rounded-xl border border-purple-200 bg-purple-50/70 p-3.5 text-xs text-purple-900">
                <p className="font-bold flex items-center gap-1.5">
                  <Smartphone size={14} className="text-purple-600" />
                  Instrucciones de pago por Nequi:
                </p>
                <p className="mt-1 text-purple-800">
                  Al confirmar tu {labels.orderLabel}, podrás transferir directamente al Nequi de la {labels.businessLabel} o enviar el comprobante por WhatsApp.
                </p>
              </div>
            )}
            {paymentMethod === 'CASH' && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
                <p className="font-bold flex items-center gap-1.5">
                  <Banknote size={14} className="text-emerald-600" />
                  Pago en Efectivo:
                </p>
                <p className="mt-1 text-emerald-800">
                  Ten el dinero listo al recibir tu {labels.orderLabel}. Si necesitas cambio o billetes grandes, puedes especificarlo en las notas.
                </p>
              </div>
            )}
          </div>
        </div>
        <div className="mt-5 grid gap-3">
          {fulfillmentMode === 'DELIVERY' && !deliveryLocation ? (
            <div className="safe-panel border-amber-200 bg-amber-50 p-4">
              <div className="flex items-start gap-3">
                <MapPinned className="mt-0.5 text-amber-600" size={18} />
                <div>
                  <p className="text-sm font-black text-amber-900">Ubica tu dirección para calcular el domicilio</p>
                  <p className="mt-1 text-sm text-amber-800">El costo se mostrará cuando selecciones tu ubicación en el mapa.</p>
                </div>
              </div>
            </div>
          ) : effectiveZone ? (
            <div className="safe-panel p-4">
              <div className="flex items-start gap-3">
                <MapPinned className="mt-0.5 text-[color:var(--color-primary)]" size={18} />
                <div>
                  <p className="text-sm font-black">Entrega en {effectiveZone.name}</p>
                  <p className="mt-1 text-sm text-stone-600">Costo {formatCurrency(effectiveZone.fee || 0)}{effectiveZone.estimatedMinutes ? ` · aprox. ${effectiveZone.estimatedMinutes} min` : ''}</p>
                </div>
              </div>
            </div>
          ) : null}
          {scheduledPreview ? (
            <div className="safe-panel p-4">
              <div className="flex items-start gap-3">
                <Clock3 className="mt-0.5 text-[color:var(--color-primary)]" size={18} />
                <div>
                  <p className="text-sm font-black">{labels.orderLabel} programado</p>
                  <p className="mt-1 text-sm text-stone-600">{scheduledPreview}</p>
                </div>
              </div>
            </div>
          ) : null}
          {pointsToRedeem > 0 ? (
            <div className="safe-panel p-4">
              <div className="flex items-start gap-3">
                <Star className="mt-0.5 text-amber-500" size={18} />
                <div>
                  <p className="text-sm font-black">Puntos canjeados: {pointsToRedeem} pts</p>
                  <p className="mt-1 text-sm text-stone-600">Descuento de {formatCurrency(pointsToRedeem * (loyalty.pointsValue || 10))}</p>
                </div>
              </div>
            </div>
          ) : null}
          {selectedCoupon ? (
            <div className="safe-panel p-4">
              <div className="flex items-start gap-3">
                <Ticket className="mt-0.5 text-[color:var(--color-primary)]" size={18} />
                <div>
                  <p className="text-sm font-black">Cupon aplicado: {selectedCoupon.code}</p>
                  <p className="mt-1 text-sm text-stone-600">Ahorro estimado de {formatCurrency(discountAmount)}</p>
                </div>
              </div>
            </div>
          ) : null}
        </div>
        {error && <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
        <div className="mt-5 rounded-[28px] bg-stone-950 p-5 text-white">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.18em] text-stone-300">
            <ShieldCheck size={14} />
            Resumen final
          </div>
          <div className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-stone-300">Subtotal</span>
              <span className="font-black">{formatCurrency(subtotal)}</span>
            </div>
            {deliveryFee > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-stone-300">{labels.fulfillmentLabel.charAt(0).toUpperCase() + labels.fulfillmentLabel.slice(1)}</span>
                <span className="font-black">{formatCurrency(deliveryFee)}</span>
              </div>
            )}
            {deliveryUnavailable && <p className="mt-2 text-sm font-semibold text-red-600">Esta dirección está demasiado lejos para realizar el domicilio.</p>}
            {pointsToRedeem > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-amber-300">Puntos canjeados ({pointsToRedeem})</span>
                <span className="font-black text-amber-300">- {formatCurrency(pointsDiscount)}</span>
              </div>
            )}
            {selectedCoupon ? (
              <div className="flex items-center justify-between">
                <span className="text-stone-300">Descuento {selectedCoupon.code}</span>
                <span className="font-black text-emerald-300">- {formatCurrency(discountAmount)}</span>
              </div>
            ) : null}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4">
            <span className="text-sm font-bold text-stone-300">Total</span>
            <span className="text-3xl font-black">{formatCurrency(totalWithExtras)}</span>
          </div>
        </div>
        <button type="submit" disabled={submitting} className="btn-primary mt-5 w-full">
          {submitting ? 'Procesando...' : paymentMethod === 'WOMPI' ? 'Pagar en linea' : `Confirmar ${labels.orderLabel}`}
        </button>
      </form>
    </div>
  );
}
