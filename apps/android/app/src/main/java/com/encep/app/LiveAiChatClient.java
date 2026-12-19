package com.encep.app;

import org.json.JSONObject;
import io.socket.client.IO;
import io.socket.client.Socket;
import io.socket.emitter.Emitter;

/** Socket.IO bridge to the ENCEP SessionGateway. Provider credentials never live in the APK. */
public final class LiveAiChatClient {
    public interface Listener {
        void onReply(String reply);
        void onError(String error);
    }
    private final Listener listener;
    private final Socket socket;
    private boolean replyDelivered = false;

    public LiveAiChatClient(String serverUrl, Listener listener) {
        this.listener = listener;
        Socket created;
        try {
            IO.Options options = new IO.Options();
            options.timeout = 12000;
            options.reconnection = false;
            final Socket candidate = IO.socket(serverUrl, options);
            created = candidate;
            candidate.on(Socket.EVENT_CONNECT_ERROR, args -> fail(args.length > 0 ? String.valueOf(args[0]) : "connection error"));
            candidate.on("chat:error", args -> fail(readMessage(args)));
            candidate.on("agent:event", args -> {
                if (args.length == 0 || !(args[0] instanceof JSONObject)) return;
                JSONObject event = (JSONObject) args[0];
                JSONObject data = event.optJSONObject("data");
                if (data == null) return;
                String text = data.optString("text", "").trim();
                String stream = event.optString("stream", "");
                String phase = data.optString("phase", "");
                if (!text.isEmpty() && "assistant".equals(stream) && ("end".equals(phase) || "message".equals(phase))) {
                    if (!replyDelivered) {
                        replyDelivered = true;
                        listener.onReply(text);
                        candidate.disconnect();
                    }
                }
                String error = data.optString("error", "").trim();
                if (!error.isEmpty() && "error".equals(stream)) fail(error);
            });
            candidate.on(Socket.EVENT_CONNECT, args -> candidate.emit("chat:message", new JSONObject().put("content", pendingMessage)));
        } catch (Exception ex) {
            listener.onError(ex.getMessage() == null ? "invalid backend URL" : ex.getMessage());
            created = null;
        }
        socket = created;
    }
    private String pendingMessage = "";
    public void send(String message) {
        pendingMessage = message;
        if (socket == null) return;
        socket.connect();
    }
    private void fail(String error) {
        if (!replyDelivered) {
            replyDelivered = true;
            listener.onError(error == null || error.isEmpty() ? "backend error" : error);
            if (socket != null) socket.disconnect();
        }
    }
    private static String readMessage(Object[] args) {
        if (args.length == 0) return "chat error";
        if (args[0] instanceof JSONObject) return ((JSONObject) args[0]).optString("message", "chat error");
        return String.valueOf(args[0]);
    }
}