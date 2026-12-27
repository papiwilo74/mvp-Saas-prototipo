import { ArrowRight, CheckCircle2, Clock3, CookingPot, MapPinned, MessageSquare, Printer, ShoppingBag, Star, Ticket, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { io } from 'socket.io-client';
import { env } from '../config/env';
import { api } from '../services/api';
import { useRestaurantConfig } from '../context/RestaurantConfigContext';
import { formatCurrency, formatDate } from '../utils/formatters';
import { buildWhatsAppOrderUrl, paymentLabels } from '../utils/whatsappOrder';
import { printOrderTicket } from '../utils/printTicket';
import { getBusinessLabels } from '../utils/businessLabels';

function getStatusSteps(labels) {
  return [
    { status: 'PENDING', label: 'Recibido', icon: CheckCircle2, color: 'text-emerald-600' },
    { status: 'PREPARING', label: labels.statusPreparingLabel, icon: CookingPot, color: 'text-blue-600' },
    { status: 'ON_THE_WAY', label: 'En camino', icon: ShoppingBag, color: 'text-purple-600' },
    { status: 'DELIVERED', label: 'Entregado', icon: CheckCircle2, color: 'text-emerald-600' }
  ];
}

// Un pago en línea solo se da por confirmado cuando el servidor lo marca como aprobado.
function getHeader({ order, labels, pointsEarned }) {
  const warning = { icon: Clock3, color: 'text-amber-600' };
  const failure = { icon: XCircle, color: 'text-red-600' };

  if (!order) {
    return { ...warning, badge: 'Sin datos', title: `No encontramos tu ${labels.orderLabel}`, text: `Si ya hiciste un ${labels.orderLabel}, consulta con la ${labels.businessLabel} antes de repetirlo.` };
  }
  if (!order.orderNumber) {
    return { ...warning, badge: 'Cargando', title: `Consultando tu ${labels.orderLabel}`, text: 'Esto tarda unos segundos.' };
  }
  if (order.status === 'CANCELLED') {
    return { ...failure, badge: `${labels.orderLabel} cancelado`, title: `Tu ${labels.orderLabel} fue cancelado`, text: `Si ya habías pagado, comunícate con la ${labels.businessLabel}.` };
  }
  if (order.paymentMethod === 'WOMPI' && ['DECLINED', 'ERROR'].includes(order.paymentStatus)) {
    return { ...failure, badge: 'Pago no aprobado', title: 'Tu pago no fue aprobado', text: `Comunícate con la ${labels.businessLabel} o vuelve a hacer el ${labels.orderLabel}.` };
  }
  if (order.paymentMethod === 'WOMPI' && order.paymentStatus !== 'APPROVED') {
    return { ...warning, badge: 'Pago pendiente', title: 'Estamos verificando tu pago', text: `Esta pantalla se actualiza sola. Si ya pagaste, no vuelvas a pagar: consulta con la ${labels.businessLabel}.` };
  }
  return {
    icon: CheckCircle2,
    color: 'text-emerald-600',
    badge: `${labels.orderLabel} confirmado`,
    title: `Tu ${labels.orderLabel} fue enviado a la ${labels.businessLabel}`,
    text: `Tu ${labels.orderLabel} fue registrado en el sistema y la ${labels.businessLabel} ya lo recibió en su panel.${pointsEarned > 0 ? ` Ganaste ${pointsEarned} puntos por esta compra.` : ''}`
  };
}

export function CheckoutSuccessPage() {
  const { state, search } = useLocation();
  // La pasarela puede pegar "?id=..." detrás de nuestro parámetro.
  const returnedOrderId = new URLSearchParams(search).get('order')?.split('?')[0] || '';

  const [saved] = useState(() => {
    let details = state?.order ? state : null;
    if (!details) {
      try {
        details = JSON.parse(sessionStorage.getItem('last_order_details'));
      } catch {
        // ignore JSON parse error
      }
    }
    if (returnedOrderId && details?.order?.id !== returnedOrderId) return { order: { id: returnedOrderId } };
    return details;
  });
  const [order, setOrder] = useState(saved?.order || null);
  const pointsEarned = saved?.pointsEarned || 0;

  const currentStatus = order?.status || 'PENDING';
  const { config: globalConfig, activeSlug } = useRestaurantConfig();

  const orderRestaurantConfig = order?.restaurantConfig;
  const config = useMemo(() => {
    if (orderRestaurantConfig) {
      return { ...globalConfig, ...orderRestaurantConfig };
    }
    return globalConfig;
  }, [globalConfig, orderRestaurantConfig]);

  const labels = useMemo(() => getBusinessLabels(config), [config]);
  const resolvedSlug = order?.restaurantSlug || activeSlug || config.slug;
  const tenantQuery = resolvedSlug ? `?restaurant=${encodeURIComponent(resolvedSlug)}` : '';

  useEffect(() => {
    if (order?.restaurantSlug) {
      try {
        sessionStorage.setItem('active_restaurant_slug', order.restaurantSlug);
        localStorage.setItem('active_restaurant_slug', order.restaurantSlug);
      } catch {
        // ignore storage errors
      }
    }
  }, [order?.restaurantSlug]);

  const whatsappUrl = useMemo(() => {
    return state?.whatsappUrl || (order ? buildWhatsAppOrderUrl({ order, config }) : '');
  }, [state?.whatsappUrl, order, config]);

  const scheduledText = order?.scheduledFor ? formatDate(order.scheduledFor) : '';
  const statusSteps = useMemo(() => getStatusSteps(labels), [labels]);
  const currentStep = statusSteps.findIndex((s) => s.status === currentStatus);

  const header = getHeader({ order, labels, pointsEarned });
  const HeaderIcon = header.icon;

  // Consulta activa (polling fallback) para garantizar avance del estado aún sin websocket
  useEffect(() => {
    if (!order?.id) return;

    let isMounted = true;
    const fetchLatestStatus = async () => {
      try {
        const { data } = await api.get(`/orders/track/${order.id}`);
        if (isMounted && data?.order) {
          setOrder((prev) => ({ ...prev, ...data.order }));
        }
      } catch {
        // Red puntual o pedido en proceso
      }
    };

    fetchLatestStatus();

    const interval = setInterval(() => {
      if (['DELIVERED', 'CANCELLED'].includes(currentStatus)) {
        clearInterval(interval);
        return;
      }
      fetchLatestStatus();
    }, 6000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [order?.id, currentStatus]);

  // Actualización en tiempo real vía Socket.IO
  useEffect(() => {
    if (!order?.id) return;

    const socket = io(env.socketUrl, {
      query: { orderId: order.id },
      transports: ['websocket', 'polling']
    });

    const handleUpdate = (updated) => {
      if (!updated) return;
      if (updated.id === order?.id) {
        setOrder((prev) => ({ ...prev, ...updated }));
      }
    };

    socket.on('order-updated', handleUpdate);
    socket.on('order-status-changed', handleUpdate);

    return () => {
      socket.off('order-updated', handleUpdate);
      socket.off('order-status-changed', handleUpdate);
      socket.disconnect();
    };
  }, [order?.id]);

  return (
    <div className="container-page py-8">
      <div className="glass-panel mx-auto max-w-2xl p-6 text-center sm:p-8">
        <span className={`badge-chip ${header.color}`}>{header.badge}</span>
        <HeaderIcon className={`mx-auto mt-5 ${header.color}`} size={60} />
        <h1 className="mt-4 text-3xl font-black tracking-tight">{header.title}</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-stone-600">{header.text}</p>
        {order?.orderNumber ? (
          <>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <div className="safe-panel p-5 text-left text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-stone-600">{labels.orderLabel}</span>
                  <span className="font-black">#{order.orderNumber}</span>
                </div>
                <div className="mt-3 flex justify-between gap-3">
                  <span className="text-stone-600">Total</span>
                  <span className="font-black">{formatCurrency(order.total)}</span>
                </div>
                <div className="mt-3 flex justify-between items-center gap-3">
                  <span className="text-stone-600">Pago</span>
                  <div className="flex items-center gap-2">
                    <span className="font-black">{paymentLabels[order.paymentMethod] || 'Simulado'}</span>
                    {order.paymentMethod === 'NEQUI' && (
                      <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-bold text-purple-700">
                        Transferencia / QR
                      </span>
                    )}
                    {order.paymentMethod === 'CASH' && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                        Contra entrega
                      </span>
                    )}
                  </div>
                </div>
                {order.deliveryFeeApplied > 0 ? (
                  <div className="mt-3 flex justify-between gap-3">
                    <span className="text-stone-600">{labels.fulfillmentLabel}</span>
                    <span className="font-black">{formatCurrency(order.deliveryFeeApplied)}</span>
                  </div>
                ) : null}
                {order.couponCode ? (
                  <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-emerald-700">
                    <Ticket size={16} />
                    Cupon aplicado: {order.couponCode}
                  </div>
                ) : null}
              </div>
              <div className="safe-panel p-5 text-left text-sm">
                <div className="flex items-start gap-3">
                  <ShoppingBag className="mt-0.5 text-emerald-600" size={18} />
                  <div>
                    <p className="font-black">La {labels.businessLabel} ya tiene tu {labels.orderLabel}</p>
                    <p className="mt-1 text-stone-600">Recibirás actualizaciones del estado cuando estén disponibles.</p>
                  </div>
                </div>
                {order.deliveryZoneName ? (
                  <div className="mt-4 flex items-start gap-3">
                    <MapPinned className="mt-0.5 text-[color:var(--color-primary)]" size={18} />
                    <div>
                      <p className="font-black">Zona de {labels.fulfillmentLabel}</p>
                      <p className="mt-1 text-stone-600">{order.deliveryZoneName}</p>
                    </div>
                  </div>
                ) : null}
                {scheduledText ? (
                  <div className="mt-4 flex items-start gap-3">
                    <Clock3 className="mt-0.5 text-[color:var(--color-primary)]" size={18} />
                    <div>
                      <p className="font-black">{labels.orderLabel} programado</p>
                      <p className="mt-1 text-stone-600">{scheduledText}</p>
                    </div>
                  </div>
                ) : null}
                {pointsEarned > 0 ? (
                  <div className="mt-4 flex items-start gap-3">
                    <Star className="mt-0.5 text-amber-500" size={18} />
                    <div>
                      <p className="font-black">+{pointsEarned} puntos ganados</p>
                      <p className="mt-1 text-stone-600">Sigue acumulando para tu próximo descuento.</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {order.paymentMethod === 'NEQUI' && (
              <div className="mt-6 rounded-3xl border-2 border-purple-300 bg-purple-50/90 p-5 text-left shadow-sm sm:p-6">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-purple-600 text-lg font-black text-white shadow-sm">
                    N
                  </div>
                  <div>
                    <h3 className="text-base font-black text-purple-950">Paga con Nequi / Llave Bre-B o QR</h3>
                    <p className="text-xs text-purple-700">Monto total a transferir: <strong className="text-sm text-purple-950">{formatCurrency(order.total)}</strong></p>
                  </div>
                </div>

                {config?.nequiQrUrl && (
                  <div className="mt-4 flex flex-col items-center justify-center rounded-2xl border border-purple-200 bg-white p-4 text-center">
                    <span className="mb-2 text-[11px] font-black uppercase tracking-wider text-purple-900">Escanea el código QR de Nequi</span>
                    <img src={config.nequiQrUrl} alt="QR Nequi" className="h-44 w-44 rounded-xl border border-purple-100 object-contain shadow-sm" />
                    <span className="mt-2 text-xs text-stone-500">Abre tu app de Nequi y escanea este código</span>
                  </div>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col justify-between rounded-2xl border border-purple-200 bg-white p-3.5">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Número de Nequi:</span>
                      <p className="text-base font-black text-stone-900">{config?.nequiNumber || config?.phone || config?.whatsapp || 'Consultar'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const num = (config?.nequiNumber || config?.phone || config?.whatsapp || '').replace(/\s+/g, '');
                        if (num) navigator.clipboard?.writeText(num);
                      }}
                      className="mt-2 inline-flex items-center justify-center rounded-lg bg-purple-100 px-3 py-1.5 text-xs font-black text-purple-800 transition-colors hover:bg-purple-200"
                    >
                      Copiar número
                    </button>
                  </div>

                  {config?.nequiBreB ? (
                    <div className="flex flex-col justify-between rounded-2xl border border-purple-200 bg-white p-3.5">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Llave Bre-B:</span>
                        <p className="text-base font-black text-purple-900">{config.nequiBreB}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (config.nequiBreB) navigator.clipboard?.writeText(config.nequiBreB.trim());
                        }}
                        className="mt-2 inline-flex items-center justify-center rounded-lg bg-purple-100 px-3 py-1.5 text-xs font-black text-purple-800 transition-colors hover:bg-purple-200"
                      >
                        Copiar llave Bre-B
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-2xl border border-purple-200 bg-white p-3.5 text-xs text-purple-800">
                      <CheckCircle2 size={16} className="text-purple-600 shrink-0" />
                      <span>Transferencia inmediata sin comisión desde cualquier cuenta Nequi o Bancolombia.</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-col justify-between gap-3 rounded-2xl bg-purple-950 p-4 text-white sm:flex-row sm:items-center">
                  <div>
                    <p className="text-xs font-black">¿Ya realizaste la transferencia?</p>
                    <p className="text-[11px] text-purple-200">
                      Envía el comprobante para que {labels.showKitchenPanel ? `la ${labels.prepAreaLabel}` : `el ${labels.prepAreaLabel}`} pueda {labels.readyActionLabel} tu {labels.orderLabel} más rápido.
                    </p>
                  </div>
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-white shadow-sm transition-all hover:bg-emerald-600"
                    >
                      <MessageSquare size={15} />
                      Enviar Comprobante
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="mt-6">
              <p className="mb-3 text-xs font-black uppercase tracking-[0.18em] text-stone-400">Estado de tu {labels.orderLabel} en tiempo real</p>
              <div className="flex items-center justify-center gap-1">
                {statusSteps.map((step, i) => {
                  const isActive = i <= currentStep;
                  const isCurrent = i === currentStep;
                  const Icon = step.icon;
                  return (
                    <div key={step.status} className="flex items-center">
                      <div className={`flex flex-col items-center ${isActive ? '' : 'opacity-30'}`}>
                        <div className={`grid h-10 w-10 place-items-center rounded-full ${isActive ? 'bg-stone-950 text-white' : 'bg-stone-200 text-stone-500'}`}>
                          <Icon size={16} />
                        </div>
                        <span className="mt-1 text-xs font-bold">{step.label}</span>
                      </div>
                      {i < statusSteps.length - 1 && (
                        <div className={`mx-1 h-0.5 w-8 rounded ${isActive && !isCurrent ? 'bg-stone-950' : 'bg-stone-200'}`} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {whatsappUrl && (
              <div className="mt-5 border-t border-stone-200 pt-4">
                <p className="mb-2 text-xs text-stone-400">Opción secundaria</p>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-xs font-semibold text-stone-500 hover:text-stone-800"
                >
                  <MessageSquare size={14} />
                  También puedes enviar tu {labels.orderLabel} por WhatsApp
                </a>
              </div>
            )}
          </>
        ) : null}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {order?.orderNumber && (
            <button
              type="button"
              onClick={() => printOrderTicket(order, config)}
              className="btn-secondary flex-1 inline-flex items-center justify-center gap-2"
            >
              <Printer size={17} />
              Imprimir comprobante
            </button>
          )}
          <Link to={`/menu${tenantQuery}`} className="btn-primary flex-1">
            Seguir comprando
            <ArrowRight size={18} />
          </Link>
          <Link to={`/${tenantQuery}`} className="btn-secondary flex-1">Volver al inicio</Link>
        </div>
      </div>
    </div>
  );
}
