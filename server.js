// ============================================
// وصّل (Wassel) - سيرفر تطبيق طلب التوكتوك
// ============================================
// هذا سيرفر MVP بسيط: يستخدم الذاكرة (in-memory) لتخزين البيانات
// بدل قاعدة بيانات حقيقية، عشان يكون أسهل للتشغيل والفهم في البداية.
// لاحقًا يمكن استبدال هذي الأجزاء بقاعدة بيانات PostgreSQL حقيقية.

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { nanoid } = require("nanoid");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ------------------------------------------------
// "قاعدة البيانات" المؤقتة في الذاكرة
// ------------------------------------------------
const drivers = new Map(); // driverId -> { name, lat, lng, online, socketId, currentRideId }
const rides = new Map();   // rideId -> { passengerId, passengerName, pickup, dropoff, status, driverId, price }

// سعر تقريبي: سعر أساسي + سعر لكل كيلومتر
const BASE_FARE = 500;      // جنيه سوداني (رقم افتراضي، عدّله كما يناسبك)
const PER_KM_FARE = 300;

// حساب المسافة بين نقطتين (بالكيلومتر) - معادلة Haversine
function distanceKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

function estimatePrice(pickup, dropoff) {
  const km = distanceKm(pickup, dropoff);
  const price = BASE_FARE + km * PER_KM_FARE;
  return { km: Math.round(km * 10) / 10, price: Math.round(price / 50) * 50 };
}

// إيجاد أقرب سائق متصل وغير مشغول برحلة
function findNearestAvailableDriver(pickup) {
  let nearest = null;
  let minDist = Infinity;
  for (const [id, d] of drivers) {
    if (!d.online || d.currentRideId) continue;
    const dist = distanceKm(pickup, { lat: d.lat, lng: d.lng });
    if (dist < minDist) {
      minDist = dist;
      nearest = { id, ...d };
    }
  }
  return nearest;
}

// ------------------------------------------------
// REST API بسيط (للأمور غير اللحظية)
// ------------------------------------------------
app.get("/api/health", (req, res) => res.json({ ok: true }));

// ------------------------------------------------
// اتصالات Socket.io - قلب النظام اللحظي
// ------------------------------------------------
io.on("connection", (socket) => {
  // ==== أحداث السائق ====

  // السائق يعلن نفسه ويدخل "أونلاين"
  socket.on("driver:online", ({ driverId, name, lat, lng }) => {
    drivers.set(driverId, {
      name,
      lat,
      lng,
      online: true,
      socketId: socket.id,
      currentRideId: null,
    });
    socket.driverId = driverId;
    socket.join("drivers");
    console.log(`سائق متصل: ${name} (${driverId})`);
  });

  // تحديث موقع السائق كل بضع ثوانٍ
  socket.on("driver:location", ({ driverId, lat, lng }) => {
    const d = drivers.get(driverId);
    if (!d) return;
    d.lat = lat;
    d.lng = lng;
    // لو السائق مرتبط برحلة جارية، أرسل موقعه المباشر للراكب
    if (d.currentRideId) {
      const ride = rides.get(d.currentRideId);
      if (ride) {
        io.to(ride.passengerSocketId).emit("ride:driverLocation", { lat, lng });
      }
    }
  });

  // السائق يقبل رحلة
  socket.on("driver:acceptRide", ({ driverId, rideId }) => {
    const ride = rides.get(rideId);
    const driver = drivers.get(driverId);
    if (!ride || !driver || ride.status !== "searching") return;

    ride.status = "accepted";
    ride.driverId = driverId;
    driver.currentRideId = rideId;

    io.to(ride.passengerSocketId).emit("ride:accepted", {
      rideId,
      driver: { name: driver.name, lat: driver.lat, lng: driver.lng },
    });
  });

  // السائق ينهي الرحلة
  socket.on("driver:completeRide", ({ driverId, rideId }) => {
    const ride = rides.get(rideId);
    const driver = drivers.get(driverId);
    if (!ride || !driver) return;

    ride.status = "completed";
    driver.currentRideId = null;
    io.to(ride.passengerSocketId).emit("ride:completed", { rideId });
  });

  // السائق يدخل "أوفلاين"
  socket.on("driver:offline", ({ driverId }) => {
    const d = drivers.get(driverId);
    if (d) d.online = false;
  });

  // ==== أحداث الراكب ====

  // الراكب يطلب رحلة
  socket.on("passenger:requestRide", ({ passengerName, pickup, dropoff }) => {
    const rideId = nanoid(8);
    const { km, price } = estimatePrice(pickup, dropoff);

    rides.set(rideId, {
      passengerName,
      pickup,
      dropoff,
      status: "searching",
      driverId: null,
      price,
      km,
      passengerSocketId: socket.id,
    });

    socket.emit("ride:created", { rideId, price, km });

    // ابحث عن أقرب سائق وأرسل له الطلب
    const nearest = findNearestAvailableDriver(pickup);
    if (nearest) {
      io.to(nearest.socketId).emit("ride:newRequest", {
        rideId,
        passengerName,
        pickup,
        dropoff,
        price,
        km,
      });
    } else {
      socket.emit("ride:noDriverAvailable", { rideId });
    }
  });

  // الراكب يلغي الرحلة
  socket.on("passenger:cancelRide", ({ rideId }) => {
    const ride = rides.get(rideId);
    if (!ride) return;
    ride.status = "cancelled";
    if (ride.driverId) {
      const driver = drivers.get(ride.driverId);
      if (driver) driver.currentRideId = null;
    }
  });

  // قطع الاتصال
  socket.on("disconnect", () => {
    if (socket.driverId) {
      const d = drivers.get(socket.driverId);
      if (d) d.online = false;
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚕 وصّل يعمل الآن على المنفذ ${PORT}`);
});
