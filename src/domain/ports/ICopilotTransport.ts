import type {
  AgentToolTrace,
  CircuitBreakerState,
  CopilotSessionState,
} from "../entities/CopilotSession";

export type CopilotWireEvent =
  | {
      readonly type: "stream.ack";
      readonly commandId: string;
      readonly serverSeq: number;
    }
  | {
      readonly type: "stream.tool";
      readonly commandId: string;
      readonly serverSeq: number;
      readonly trace: AgentToolTrace;
    }
  | {
      readonly type: "stream.token";
      readonly commandId: string;
      readonly serverSeq: number;
      readonly tokenDelta: string;
      readonly timestamp: number;
    }
  | {
      readonly type: "stream.complete";
      readonly commandId: string;
      readonly serverSeq: number;
      readonly timestamp: number;
    }
  | {
      readonly type: "stream.rollback";
      readonly commandId: string;
      readonly reasonCode:
        | "GUARDRAIL_BLOCKED"
        | "RATE_LIMITED"
        | "CIRCUIT_OPEN"
        | "TRANSPORT_ERROR"
        | "USER_CANCELLED";
      readonly message: string;
      readonly timestamp: number;
    }
  | {
      readonly type: "transport.state";
      readonly connectionStatus: CopilotSessionState["connectionStatus"];
      readonly circuitState: CircuitBreakerState;
    };

export type CopilotEventListener = (event: CopilotWireEvent) => void;

export interface SubmitTransportOptions {
  readonly simulateDrop?: boolean;
}

export interface ICopilotTransport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  submitCommand(
    commandId: string,
    prompt: string,
    options?: SubmitTransportOptions,
  ): Promise<void>;
  cancelCommand(commandId: string): Promise<void>;
  requestReplay(fromSeq: number): Promise<void>;
  subscribe(listener: CopilotEventListener): () => void;
  getCircuitState(): CircuitBreakerState;
}
