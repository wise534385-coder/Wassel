// ============================================
// منطق شاشة الراكب
// ============================================

const socket = io();

// هوية مؤقتة للراكب (في نسخة حقيقية تجي من تسجيل الدخول عبر رقم الهاتف)
const passengerName = localStorage.getItem("wassel_passenger_name") || "راكب-" + Math.floor(Math.random() * 900 + 100);
localStorage.setItem("wassel_passenger_name", passengerName);

let map, pickupMarker, dropoffMarker, driverMarker;
let pickup = null;
let dropoff = null;
let currentRideId = null;

const sheets = {
  request: document.getElementById("requestSheet"),
  searching: document.getElementById("searchingSheet"),
  trip: document.getElementById("tripSheet"),
  noDriver: document.getElementById("noDriverSheet"),
};

function showSheet(name) {
  Object.values(sheets).forEach((s) => s.classList.add("hidden"));
  sheets[name].classList.remove("hidden");
}

// -------------------- تهيئة الخريطة --------------------
function initMap(lat, lng) {
  map = L.map("map", { zoomControl: false }).setView([lat, lng], 15);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap",
    maxZoom: 19,
  }).addTo(map);

  const pickupIcon = L.divIcon({
    className: "",
    html: '<div style="width:16px;height:16px;background:#2f6b3a;border:3px solid white;border-radius:50%;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>',
    iconSize: [16, 16],
  });

  pickup = { lat, lng };
  pickupMarker = L.marker([lat, lng], { icon: pickupIcon }).addTo(map);
  document.getElementById("pickupInput").value = `موقعك الحالي (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

  // الضغط على الخريطة يحدد الوجهة
  map.on("click", (e) => {
    setDropoff(e.latlng.lat, e.latlng.lng);
  });
}

function setDropoff(lat, lng) {
  dropoff = { lat, lng };
  const dropIcon = L.divIcon({
    className: "",
    html: '<div style="width:16px;height:16px;background:#c1502e;border:3px solid white;border-radius:50%;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>',
    iconSize: [16, 16],
  });

  if (dropoffMarker) map.removeLayer(dropoffMarker);
  dropoffMarker = L.marker([lat, lng], { icon: dropIcon }).addTo(map);
  document.getElementById("dropoffInput").value = `وجهة محددة (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
  document.getElementById("hintText").textContent = "جاهز؟ اضغط اطلب توكتوك.";

  const km = haversine(pickup, dropoff);
  const estimated = Math.round((500 + km * 300) / 50) * 50;
  document.getElementById("fareMeter").classList.remove("hidden");
  document.getElementById("fareAmount").textContent = estimated;
  document.getElementById("requestBtn").disabled = false;
}

function haversine(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

// -------------------- تحديد الموقع الجغرافي --------------------
if (navigator.geolocation) {
  navigator.geolocation.getCurrentPosition(
    (pos) => initMap(pos.coords.latitude, pos.coords.longitude),
    () => initMap(15.5007, 32.5599) // موقع افتراضي: الخرطوم
  );
} else {
  initMap(15.5007, 32.5599);
}

// -------------------- طلب الرحلة --------------------
document.getElementById("requestBtn").addEventListener("click", () => {
  if (!pickup || !dropoff) return;
  socket.emit("passenger:requestRide", { passengerName, pickup, dropoff });
  showSheet("searching");
});

document.getElementById("cancelSearchBtn").addEventListener("click", () => {
  if (currentRideId) socket.emit("passenger:cancelRide", { rideId: currentRideId });
  showSheet("request");
});

document.getElementById("retryBtn").addEventListener("click", () => {
  showSheet("request");
});

document.getElementById("shareTripBtn").addEventListener("click", () => {
  const text = `أنا في رحلة توكتوك عبر وصّل من ${document.getElementById("pickupInput").value} إلى ${document.getElementById("dropoffInput").value}`;
  if (navigator.share) {
    navigator.share({ text });
  } else {
    navigator.clipboard.writeText(text);
    alert("تم نسخ تفاصيل رحلتك، شاركها مع شخص موثوق.");
  }
});

// -------------------- أحداث السيرفر --------------------
socket.on("ride:created", ({ rideId }) => {
  currentRideId = rideId;
});

socket.on("ride:noDriverAvailable", () => {
  showSheet("noDriver");
});

socket.on("ride:accepted", ({ driver }) => {
  document.getElementById("driverName").textContent = driver.name;
  document.getElementById("driverInitial").textContent = driver.name.charAt(0);
  showSheet("trip");

  const tuktukIcon = L.divIcon({
    className: "",
    html: "🛺",
    iconSize: [28, 28],
  });
  driverMarker = L.marker([driver.lat, driver.lng], { icon: tuktukIcon }).addTo(map);
});

socket.on("ride:driverLocation", ({ lat, lng }) => {
  if (driverMarker) {
    driverMarker.setLatLng([lat, lng]);
  }
});

socket.on("ride:completed", () => {
  alert("وصلت! شكرًا لاستخدامك وصّل 🙏");
  location.reload();
});
