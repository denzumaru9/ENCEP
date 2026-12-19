package com.encep.app;

import org.json.JSONObject;

import java.net.URISyntaxException;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.ArrayDeque;
import java.util.Queue;

import io.socket.client.IO;
import io.socket.client.Socket;

/** Authenticated Socket.IO bridge for native owner chat. */
final class RemoteChatClient {
    interface Listener {
        void onConnected();
        void onAssistantMessage(String sessionKey, String eventId, String text, long timestamp);
        void onSessionCreated(String sessionId);
        void onError(String message);
    }

    private Socket socket;
    private Listener listener;
    private boolean connecting;
    private final Queue<JSONObject> pendingMessages = new ArrayDeque<>();

    private void flushPendingMessages() {
        while (socket != null && socket.connected() && !pendingMessages.isEmpty()) {
            socket.emit("chat:message", pendingMessages.poll());
        }
    }

    synchronized void connect(String baseUrl, String accessToken, Listener callback) throws URISyntaxException {
        if (socket != null && (socket.connected() || connecting)) return;
        disconnect();
        listener = callback;
        connecting = true;
        IO.Options options = IO.Options.builder()
                .setTransports(new String[]{"websocket"})
                .setExtraHeaders(Collections.singletonMap(
                        "Authorization", Collections.singletonList("Bearer " + accessToken)))
                .setReconnection(true)
                .setReconnectionAttempts(Integer.MAX_VALUE)
                .setReconnectionDelay(1000)
                .build();
        socket = IO.socket(baseUrl, options);
        socket.on(Socket.EVENT_CONNECT, args -> {
            synchronized (RemoteChatClient.this) { connecting = false; }
            synchronized (RemoteChatClient.this) { flushPendingMessages(); }
            Listener current = listener;
            if (current != null) current.onConnected();
        });
        socket.on("session:created", args -> {
            if (args.length == 0 || !(args[0] instanceof JSONObject)) return;
            String id = ((JSONObject) args[0]).optString("sessionId", "");
            Listener current = listener;
            if (current != null && !id.isEmpty()) current.onSessionCreated(id);
        });
        socket.on("agent:event", args -> {
            if (args.length == 0 || !(args[0] instanceof JSONObject)) return;
            JSONObject event = (JSONObject) args[0];
            if (!"assistant".equals(event.optString("stream"))) return;
            JSONObject data = event.optJSONObject("data");
            if (data == null) return;
            String text = data.optString("text", "").trim();
            if (text.isEmpty()) return;
            Listener current = listener;
            if (current != null) current.onAssistantMessage(
                    event.optString("sessionKey", ""), event.optString("id", ""), text,
                    event.optLong("timestamp", System.currentTimeMillis()));
        });
        socket.on("chat:error", args -> {
            String message = "Backend tidak dapat memproses pesan.";
            if (args.length > 0 && args[0] instanceof JSONObject) {
                message = ((JSONObject) args[0]).optString("message", message);
            }
            Listener current = listener;
            if (current != null) current.onError(message);
        });
        socket.on(Socket.EVENT_CONNECT_ERROR, args -> {
            synchronized (RemoteChatClient.this) { connecting = false; }
            Listener current = listener;
            if (current != null) current.onError("Koneksi ke backend ENCEP gagal. Periksa jaringan atau sesi login.");
        });
        socket.connect();
    }

    synchronized boolean isConnected() {
        return socket != null && socket.connected();
    }

    synchronized void sendMessage(String content, String sessionId) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("content", content);
            if (sessionId != null && !sessionId.isEmpty()) payload.put("sessionId", sessionId);
            if (socket == null || !socket.connected()) {
                pendingMessages.offer(payload);
                return;
            }
            socket.emit("chat:message", payload);
        } catch (Exception error) {
            Listener current = listener;
            if (current != null) current.onError("Pesan tidak dapat dikirim ke backend.");
        }
    }

    synchronized void disconnect() {
        if (socket != null) {
            socket.off();
            socket.disconnect();
            socket.close();
            socket = null;
        }
        listener = null;
        connecting = false;
        pendingMessages.clear();
    }
}
