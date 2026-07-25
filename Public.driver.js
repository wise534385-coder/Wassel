// ============================================
// منطق شاشة السائق
// ============================================

const socket = io();

// هوية مؤقتة للسائق (في نسخة حقيقية تجي من تسجيل الدخول + رفع وثائق)
const driverId = localStorage.getItem("wassel_driver_id") || "driver-" + Math.floor(Math.random() * 9000 + 1000);
const driverName = localStorage.getItem("wassel_driver_name") || "سائق-" + driverId.slice(-4);
localStorage.setItem("wassel_driver_id", driverId);
localStorage.setItem("wassel_driver_name", driverName);

let map, selfMarker, locationWatchId;
let isOnline = false;
let currentRideId = null;
let tripsToday = 0;
let earningsToday = 0;
let currentLat = 15.5007, currentLng = 32.5599; // افتراضي: الخرطوم

const sheets = {
  main: document.getElementById("mainSheet"),
  request: document.getElementById("requestSheet"),
  activeTrip: document.getElementById("activeTripSheet"),
};

function showSheet(name) {
  Object.values(sheets).forEach((s) => s.classList.add("hidden"));
  sheets[name].classList.remove("hidden");
}

function initMap(lat, lng) {
  map = L.map("map", { zoomControl: false }).setView([lat, lng], 15);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap",
    maxZoom: 19,
  }).addTo(map);

  const tuktukIcon = L.divIcon({ className: "", html: "🛺", iconSize: [30, 30] });
  selfMarker = L.marker([lat, lng], { icon: tuktukIcon }).addTo(map);
}

if (navigator.geolocation) {
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      currentLat = pos.coords.latitude;
      currentLng = pos.coords.longitude;
      initMap(currentLat, currentLng);
    },
    () => initMap(currentLat, currentLng)
  );
} else {
  initMap(currentLat, currentLng);
}

// -------------------- تبديل حالة الاتصال --------------------
const onlineToggle = document.getElementById("onlineToggle");

onlineToggle.addEventListener("click", () => {
  isOnline = !isOnline;
  if (isOnline) {
    socket.emit("driver:online", { driverId, name: driverName, lat: currentLat, lng: currentLng });
    onlineToggle.textContent = "متصل الآن — اضغط للإيقاف";
    onlineToggle.classList.add("is-online");
    document.getElementById("waitingHint").textContent = "أنت متصل، بانتظار طلبات الركوب...";
    startLocationBroadcast();
  } else {
    socket.emit("driver:offline", { driverId });
    onlineToggle.textContent = "اضغط لتصبح متصلًا";
    onlineToggle.classList.remove("is-online");
    document.getElementById("waitingHint").textContent = 'اضغط "متصل" عشان تبدأ استقبال طلبات الركوب.';
    stopLocationBroadcast();
  }
});

function startLocationBroadcast() {
  if (navigator.geolocation) {
    locationWatchId = navigator.geolocation.watchPosition((pos) => {
      currentLat = pos.coords.latitude;
      currentLng = pos.coords.longitude;
      if (selfMarker) selfMarker.setLatLng([currentLat, currentLng]);
      socket.emit("driver:location", { driverId, lat: currentLat, lng: currentLng });
    });
  }
}

function stopLocationBroadcast() {
  if (locationWatchId) navigator.geolocation.clearWatch(locationWatchId);
}

// -------------------- استقبال طلب رحلة جديد --------------------
let pendingRequest = null;
let countdownTimer = null;

socket.on("ride:newRequest", (req) => {
  pendingRequest = req;
  document.getElementById("reqInitial").textContent = req.passengerName.charAt(0);
  document.getElementById("reqName").textContent = req.passengerName;
  document.getElementById("reqDistance").textContent = `${req.km} كم تقريبًا`;
  document.getElementById("reqFare").textContent = req.price;

  // إعادة تشغيل أنيميشن العد التنازلي
  const fill = document.getElementById("countdownFill");
  fill.style.animation = "none";
  void fill.offsetWidth;
  fill.style.animation = "shrink 15s linear forwards";

  showSheet("request");

  clearTimeout(countdownTimer);
  countdownTimer = setTimeout(() => {
    if (pendingRequest && pendingRequest.rideId === req.rideId) {
      showSheet("main");
      pendingRequest = null;
    }
  }, 15000);
});

document.getElementById("acceptBtn").addEventListener("click", () => {
  if (!pendingRequest) return;
  currentRideId = pendingRequest.rideId;
  socket.emit("driver:acceptRide", { driverId, rideId: currentRideId });

  document.getElementById("activeInitial").textContent = pendingRequest.passengerName.charAt(0);
  document.getElementById("activeName").textContent = pendingRequest.passengerName;
  showSheet("activeTrip");
  pendingRequest = null;
  clearTimeout(countdownTimer);
});

document.getElementById("declineBtn").addEventListener("click", () => {
  pendingRequest = null;
  clearTimeout(countdownTimer);
  showSheet("main");
});

document.getElementById("completeBtn").addEventListener("click", () => {
  if (!currentRideId) return;
  socket.emit("driver:completeRide", { driverId, rideId: currentRideId });

  tripsToday += 1;
  // نقدر نجيب السعر الحقيقي من السيرفر، هنا نقدّره تقريبيًا للعرض فقط
  document.getElementById("tripsCount").textContent = tripsToday;

  currentRideId = null;
  showSheet("main");
});
