import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { reportAppError } from '../utils/errorReporter';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
  errorCode: string;
  isPermissionError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
    errorCode: '',
    isPermissionError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    const raw = (error.message || '').trim();
    const lower = raw.toLowerCase();
    const isPermissionError =
      lower.includes('permission') ||
      lower.includes('permiso') ||
      lower.includes('acceso denegado') ||
      lower.includes('sesión expiró') ||
      lower.includes('no autorizad') ||
      lower.includes('solo admin');

    const message = raw || 'Ocurrió un error inesperado.';
    return { hasError: true, errorMessage: message, errorCode: '', isPermissionError };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary capturó un fallo:', error, errorInfo);
    const reported = reportAppError({
      source: 'ui',
      pgCode: 'UI_CRASH',
      userMessage: 'Ocurrió un fallo inesperado en la pantalla. Ya se guardó el reporte para revisión.',
      technicalMessage: error.message || String(error),
      context: {
        componentStack: (errorInfo.componentStack || '').slice(0, 400),
      },
    });
    this.setState({ errorCode: reported.errorCode });
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '', errorCode: '', isPermissionError: false });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen warehouse-mesh flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mb-5">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 mb-2">
              {this.state.isPermissionError ? 'Acceso denegado en almacén' : 'Error en la aplicación'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-4">
              {this.state.errorMessage}
            </p>
            {this.state.errorCode && (
              <p className="inline-flex items-center px-3 py-1 rounded-lg bg-slate-100 text-slate-800 font-mono text-xs font-bold mb-6">
                Código: {this.state.errorCode}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReset}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 active:scale-[0.98] transition-all cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
