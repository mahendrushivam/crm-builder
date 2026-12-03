import type { Preview } from '@storybook/react';
import { ConfigProvider } from 'antd';
import '../src/index.css';
import { theme } from '../src/theme';

const preview: Preview = {
  decorators: [
    (Story) => (
      <ConfigProvider theme={theme}>
        <div className="p-6">
          <Story />
        </div>
      </ConfigProvider>
    ),
  ],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
