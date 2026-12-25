import { useState, useEffect, useRef, useCallback } from "react";
import { getDwellIdsFromNames, getAllDwells } from "../config/dwellConfig";

export function useDwellMonitoring(isRunning) {
  const [dwellStatus, setDwellStatus] = useState(new Map());
  const [liveData, setLiveData] = useState(new Map());
  const [selectedDwellData, setSelectedDwellData] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("idle");
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);

  const connectWebSocket = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    try {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        setConnectionStatus("connected");
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);

          if (message.type === "dwellPacketReceived") {
            setDwellStatus((prev) => {
              const updated = new Map(prev);
              const dwellId = message.dwellId;
              updated.set(dwellId, {
                ...prev.get(dwellId),
                receiving: true,
                playStatus: message.status,
                lastUpdated: message.receivedAt || Date.now(),
              });
              return updated;
            });

            setLiveData((prev) => {
              const updated = new Map(prev);
              updated.set(message.dwellId, {
                fields: message.fields,
                dwellName: message.dwellName,
                receivedAt: message.receivedAt || Date.now(),
              });
              return updated;
            });

            if (message.selected) {
              setSelectedDwellData({
                dwellId: message.dwellId,
                dwellName: message.dwellName,
                fields: message.fields,
                receivedAt: message.receivedAt || Date.now(),
              });
            }
          }

          if (message.type === "unknownDwell") {
            console.warn(`Unknown Dwell Type received: ${message.dwellType}`);
          }

          if (message.type === "dwellMonitoringStatus") {
            setConnectionStatus(message.status);
          }
        } catch (error) {
          console.error("Error processing WebSocket message:", error);
        }
      };

      ws.onerror = () => {
        setConnectionStatus("error");
      };

      ws.onclose = () => {
        setConnectionStatus("disconnected");
        if (isRunning) {
          reconnectTimeoutRef.current = setTimeout(() => {
            connectWebSocket();
          }, 2000);
        }
      };

      wsRef.current = ws;
    } catch (error) {
      console.error("WebSocket connection error:", error);
      setConnectionStatus("error");
    }
  }, [isRunning]);

  const startMonitoring = useCallback((selectedDwellNames) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      console.warn("WebSocket not connected");
      return;
    }

    const dwellIds = getDwellIdsFromNames(selectedDwellNames);
    wsRef.current.send(
      JSON.stringify({
        type: "startDwellMonitoring",
        dwellIds,
      })
    );
  }, []);

  const stopMonitoring = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: "stopDwellMonitoring",
        })
      );
    }
  }, []);

  useEffect(() => {
    if (isRunning) {
      connectWebSocket();
    } else {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        stopMonitoring();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    }

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, [isRunning, connectWebSocket, stopMonitoring]);

  const getDwellStatus = useCallback((dwellName) => {
    const allDwells = getAllDwells();
    const dwell = allDwells.find((d) => d.name === dwellName);
    return dwell ? dwellStatus.get(dwell.id) : null;
  }, [dwellStatus]);

  const getLiveData = useCallback((dwellId) => {
    return liveData.get(dwellId) || null;
  }, [liveData]);

  return {
    connectionStatus,
    dwellStatus,
    selectedDwellData,
    startMonitoring,
    stopMonitoring,
    getDwellStatus,
    getLiveData,
  };
}
