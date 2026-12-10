/* eslint-disable no-param-reassign */
/* eslint-disable no-console */

import { ApplicationInsights, ITelemetryItem } from '@microsoft/applicationinsights-web'
import { ClickAnalyticsPlugin } from '@microsoft/applicationinsights-clickanalytics-js'

declare global {
  interface Document {
    initialiseTelemetry(
      applicationInsightsConnectionString: string,
      applicationInsightsRoleName: string,
      userName: string,
    ): void
  }
}

let appInsightsInstance: ApplicationInsights | undefined

const trackEvent = (name: string, properties: Record<string, unknown> = {}): void => {
  console.warn(`[telemetry] ${name}`, properties)
  appInsightsInstance?.trackEvent({ name, properties })
}

document.initialiseTelemetry = (applicationInsightsConnectionString, applicationInsightsRoleName, userName) => {
  if (!applicationInsightsConnectionString) {
    console.log('AppInsights not configured')
    return
  }

  const clickPluginInstance = new ClickAnalyticsPlugin()
  const contentName = (element: HTMLElement): string => {
    const id = element.getAttribute('data-ai-id')
    if (id && id.includes('PersonName')) {
      return '<Persons Name>'
    }
    const uri = element.getAttribute('title')
    if (uri && uri.includes('Select case record')) {
      return 'Search Persons Name Link'
    }
    if (element.className === 'moj-filter__tag') {
      return 'Clear Filter Tag'
    }
    if (element.className.includes('moj-datepicker')) {
      return 'Date selected'
    }
    return ''
  }
  const clickPluginConfig = {
    autoCapture: true,
    dropInvalidEvents: true,
    dataTags: {
      customDataPrefix: 'data-ai-',
      useDefaultContentNameOrId: true,
    },
    callback: {
      contentName,
    },
  }

  const appInsights = new ApplicationInsights({
    config: {
      disableXhr: true,
      connectionString: applicationInsightsConnectionString,
      autoTrackPageVisitTime: true,
      enableUnhandledPromiseRejectionTracking: true,
      extensions: [clickPluginInstance],
      extensionConfig: {
        [clickPluginInstance.identifier]: clickPluginConfig,
      },
    },
  })

  const telemetryInitializer = (envelope: ITelemetryItem): void => {
    envelope.tags['ai.cloud.role'] = applicationInsightsRoleName
    envelope.tags['ai.user.id'] = userName
  }

  appInsights.loadAppInsights()
  appInsightsInstance = appInsights
  appInsights.addTelemetryInitializer(telemetryInitializer)
  appInsights.trackPageView()
  appInsights.trackEvent({ name: 'screenSize', properties: { width: window.innerWidth, height: window.innerHeight } })
}

export default trackEvent
