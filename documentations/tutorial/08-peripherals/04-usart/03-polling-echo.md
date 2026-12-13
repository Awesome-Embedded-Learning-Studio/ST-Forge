---
title: 轮询回显
description: 把收发等待循环补成完整的回显程序，寄存器版和 HAL 版各编一遍贴出 size，翻开 HAL_UART_Transmit 的源码看它等标志的办法，再算一算每收一个字节处理器要空转多少个周期。
chapter: 8
order: 3
tags:
  - blue-pill
  - usart
difficulty: intermediate
---

# 轮询回显

上一页[收发状态与波特率寄存器](./02-registers)留了一个回显骨架，putc 等的是 TXE，getc 等的是 RXNE，咱们还答应把它写成完整能跑的程序。这一页咱们就来办这件事。咱们要做三件事。第一件事咱们给骨架补上时钟和初始化，让它变成一个完整的 main。第二件事咱们把寄存器版和 HAL 版各自在电脑上编一遍，把两个固件的 size 原样贴给您看。第三件事咱们翻开 HAL 发送函数的源码，看看 HAL 替咱们写的等待循环跟咱们自己写的差在哪。板上回显的现象这一页照旧不写死，咱们留了实验槽位，电脑上验证过的只有编译这件事。

## 把骨架补成完整程序

骨架缺的是两头，一头是开头怎么把时钟和串口配好，另一头是结尾怎么把回显循环挂进 main。咱们把上一页的三个函数原样接过来，前面咱们添一个 `clock_to_64mhz`，底下再接一个跑不停的死循环，让收进来的字节原样发回去，寄存器版的 main.c，骨架和新增的部分就是下面这些（咱们把三个函数的完整实现都收在 `.dsh/rewrite/scratch/03-polling-echo/reg/main.c` 这个文件里）：

```c
/* .dsh/rewrite/scratch/03-polling-echo/reg/main.c（节选自全文，编译清单见下文） */
#include "stm32f1xx.h"

static void clock_to_64mhz(void) {
  /* 64 MHz 落在 48-72 MHz 区间，Flash 读要插两个等待周期 */
  FLASH->ACR = FLASH_ACR_LATENCY_2 | FLASH_ACR_PRFTBE;

  RCC->CR |= RCC_CR_HSION;                  /* HSI 开 */
  while (!(RCC->CR & RCC_CR_HSIRDY)) { }    /* 等 HSI 就绪 */

  /* PLL 输入选 HSI/2（PLLSRC=0），倍频 x16（PLLMUL=0b1110），APB1 二分频到 32 MHz */
  RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_PPRE1) | RCC_CFGR_PPRE1_DIV2;
  RCC->CFGR |= RCC_CFGR_PLLMULL16;          /* PLLSRC 保持 0 */

  RCC->CR |= RCC_CR_PLLON;
  while (!(RCC->CR & RCC_CR_PLLRDY)) { }

  RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_SW) | RCC_CFGR_SW_PLL;
  while ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_PLL) { } /* 等切换完成 */
}

static void usart1_init(void) { /* 上一页的初始化，时钟门控、PA9/PA10、BRR、CR1 */ }
static void usart1_putc(uint8_t c) { /* 等 TXE 再写 DR */ }
static uint8_t usart1_getc(void) { /* 等 RXNE 再读 DR */ }

int main(void) {
  clock_to_64mhz();
  usart1_init();
  for (;;) {
    usart1_putc(usart1_getc());
  }
}

/* newlib 的 __libc_init_array 会调它，本程序没有构造器，给个空实现 */
void _init(void) { }
```

时钟这一段咱们照着黄金模板 `system.c` 的 HAL 配置，用寄存器重写了一遍，目标还是上一页算 BRR 时咱们用过的那套数，咱们把 HSI 的八兆赫二分频送进 PLL，十六倍频出 64 MHz 的主时钟，再让 APB1 二分频到 32 MHz 的档位。每一位的依据都在手册里，咱们一个一个对，Flash 的两个等待周期，RM0008 的 3.3.3 节写了，SYSCLK 落在 48 到 72 MHz 区间的时候，咱们要配两个等待状态<RefLink id="1" preview="RM0008，3.3.3 节：SYSCLK 高于 48 MHz 直到 72 MHz 时 LATENCY 配 2" />。PLL 的倍频值和 APB 分频，RCC_CFGR 的位定义在 8.3.2 节，咱们把 PLLMUL 写成 1110 就得到十六倍频，PPRE1 写成 100 得到的就是 HCLK 二分频<RefLink id="2" preview="RM0008，8.3.2 节：PLLMUL 写 1110 得 x16，PPRE1 写 100 得 HCLK/2" />。时钟切换的顺序是备好目标时钟，然后咱们再切 SYSCLK，切完咱们等 SWS 位回读确认，这套流程在[时钟那一章](../../05-boot-and-clock/02-clock-tree/02-pll-and-sysclk)咱们走过一遍了，这里咱们只是换成寄存器写法。

回显循环其实就一行，`usart1_putc(usart1_getc())`。咱们把它读给您听，CPU 停在 getc 的 while 里数 RXNE，数到 1 了咱们读出 DR，转身进的是 putc，数的是 TXE，数到 1 了就把字节写回 DR，然后咱们回去接着数 RXNE。咱们这个程序从头到尾，数的就是 TXE 和 RXNE，数完一遍咱们再来一遍，轮询的全部内容就在这了。

```mermaid
flowchart TD
    A["getc：数 RXNE"] --> B{"RXNE = 1？"}
    B -- 否 --> A
    B -- 是 --> C["读 DR，字节到手"]
    C --> D["putc：数 TXE"]
    D --> E{"TXE = 1？"}
    E -- 否 --> D
    E -- 是 --> F["写 DR，字节回线上"]
    F --> A
```

## 在电脑上把它编出来

咱们的做法是照 `firmware_probe.sh` 编黄金模板的路子，咱们把模板工程复制到 `.dsh/rewrite/scratch/03-polling-echo/` 下面，分出了 reg 和 hal 两个目录，咱们只编不烧录。寄存器版有个省事的地方，这一版咱们连 HAL 都不用，所以编译清单里只有 main.c、CMSIS 的 system_stm32f1xx.c 和启动文件三样，链接器又是开着 `--gc-sections` 的，没被调用的函数一节都不留。咱们编它用的命令是：

```bash
cmake -S .dsh/rewrite/scratch/03-polling-echo/reg \
      -B .dsh/rewrite/scratch/03-polling-echo/reg/build
cmake --build .dsh/rewrite/scratch/03-polling-echo/reg/build -j4
```

```output
[ 75%] Building ASM object CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/gcc/startup_stm32f103xb.s.obj
[ 75%] Building C object CMakeFiles/STM32F1.elf.dir/main.c.obj
[ 75%] Building C object CMakeFiles/STM32F1.elf.dir/home/charliechen/ST-forge/third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/system_stm32f1xx.c.obj
[100%] Linking C executable STM32F1.elf
   text	   data	    bss	    dec	    hex	filename
    596	      0	      0	    596	    254	/home/charliechen/ST-forge/.dsh/rewrite/scratch/03-polling-echo/reg/build/STM32F1.elf
[100%] Built target STM32F1.elf
```

size 这行是 arm-none-eabi-size 的 berkeley 格式，text 是代码和常量要占的 Flash，data 是有初值的全局变量，bss 是清零的全局变量，这个口径[链接与运行时那一章](../../06-linking-and-runtime/02-linker-script-and-map/02-placing-sections)讲过了。咱们看 text 这一列，咱们数出的是 596 字节，一个能跑 64 MHz 时钟、配串口、来回搬运字节的完整固件，就这么大。

## HAL 版：同一个循环，多出来三千多字节

HAL 版的 main 长得体面一些，咱们配引脚、配串口都变成填结构体，回显的两行换成 HAL 的收发函数。时钟配置咱们没重写，直接用的模板 `firmware/system.c` 里的 `SystemClock_Config`，所以两个固件跑的是同一个 64 MHz：

```c
/* .dsh/rewrite/scratch/03-polling-echo/hal/main.c（节选自全文，编译清单见下文） */
#include "stm32f1xx_hal.h"

UART_HandleTypeDef huart1;

int main(void) {
  HAL_Init();
  SystemClock_Config();   /* 定义在 firmware/system.c，HSI 经 PLL 到 64 MHz */

  __HAL_RCC_GPIOA_CLK_ENABLE();
  __HAL_RCC_USART1_CLK_ENABLE();

  GPIO_InitTypeDef gp = {0};
  gp.Pin = GPIO_PIN_9;                    /* PA9 = USART1_TX */
  gp.Mode = GPIO_MODE_AF_PP;
  gp.Speed = GPIO_SPEED_FREQ_HIGH;
  HAL_GPIO_Init(GPIOA, &gp);
  gp.Pin = GPIO_PIN_10;                   /* PA10 = USART1_RX */
  gp.Mode = GPIO_MODE_INPUT;
  gp.Pull = GPIO_NOPULL;
  HAL_GPIO_Init(GPIOA, &gp);

  huart1.Instance = USART1;
  huart1.Init.BaudRate = 115200;
  huart1.Init.WordLength = UART_WORDLENGTH_8B;
  huart1.Init.StopBits = UART_STOPBITS_1;
  huart1.Init.Parity = UART_PARITY_NONE;
  huart1.Init.Mode = UART_MODE_TX_RX;
  huart1.Init.HwFlowCtl = UART_HWCONTROL_NONE;
  huart1.Init.OverSampling = UART_OVERSAMPLING_16;
  if (HAL_UART_Init(&huart1) != HAL_OK) {
    for (;;) { }                          /* 配置失败就停在这儿，调试器能看见 */
  }

  uint8_t b = 0;
  while (1) {
    if (HAL_UART_Receive(&huart1, &b, 1, HAL_MAX_DELAY) != HAL_OK) { continue; }
    (void)HAL_UART_Transmit(&huart1, &b, 1, HAL_MAX_DELAY);
  }
}
```

编译命令跟寄存器版是同款的，咱们只是换到 hal 目录，这一版把模板的 HAL 源码清单整个带上了：

```bash
cmake -S .dsh/rewrite/scratch/03-polling-echo/hal \
      -B .dsh/rewrite/scratch/03-polling-echo/hal/build
cmake --build .dsh/rewrite/scratch/03-polling-echo/hal/build -j4
```

```output
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
   3944	     12	     76	   4032	    fc0	/home/charliechen/ST-forge/.dsh/rewrite/scratch/03-polling-echo/hal/build/STM32F1.elf
[100%] Built target STM32F1.elf
```

这一版的编译清单里冒出了几条警告，是 HAL 库自带的 unused parameter（`stm32f1xx_ll_utils.c` 和 `stm32f1xx_hal_pcd.c` 里的），咱们自己写的两个 main.c 是一条警告都没有的，size 的数字在两次干净重编后也都停在同一个值上。

干的是同一个回显的活，寄存器版的 text 是 596 字节，HAL 版的是 3944 字节，差出了六倍多。咱们核对过链接时开着 `--gc-sections`，只保留被调用的函数，所以这个 3944 已经是删过没用代码的结果，它是 `HAL_UART_Init` 的调用链把 UART、GPIO、RCC 几个 HAL 模块拽了进来，再加上 `HAL_Init` 和 SysTick 的那部分。多出来的这三千多字节在 Blue Pill 的 64 KB Flash 里只占百分之六上下（3944 除以 65536），真正要留意的东西在下面两节，咱们接下来就把这批字节花在哪里、轮询又贵在哪里给看明白。

## 翻开 HAL 的收发源码

HAL 的阻塞收发住在 `stm32f1xx_hal_uart.c` 里，它的真实路径咱们用探测脚本拿到了，要用的就是 `third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/stm32f1xx_hal_uart.c`。`HAL_UART_Transmit` 的发送循环，咱们从源码里复制了关键几句：

```c
    while (huart->TxXferCount > 0U)
    {
      if (UART_WaitOnFlagUntilTimeout(huart, UART_FLAG_TXE, RESET, tickstart, Timeout) != HAL_OK)
      {
        huart->gState = HAL_UART_STATE_READY;

        return HAL_TIMEOUT;
      }
      ...
      {
        huart->Instance->DR = (uint8_t)(*pdata8bits & 0xFFU);
        pdata8bits++;
      }
      huart->TxXferCount--;
    }

    if (UART_WaitOnFlagUntilTimeout(huart, UART_FLAG_TC, RESET, tickstart, Timeout) != HAL_OK)
    {
      huart->gState = HAL_UART_STATE_READY;

      return HAL_TIMEOUT;
    }
```

咱们给您对着上一页的标志位表读这段，它给每个字节等的是 TXE，写的是 DR，跟咱们 putc 干的事一模一样，末尾它还多等了一个 TC，也就是等最后一位真的走完线路，因为 RM0008 的 27.6.1 节写了，一帧发完且 TXE 已经置 1 的时候，硬件就把 TC 置位了<RefLink id="3" preview="RM0008，27.6.1 节：TC 在一帧发送完成且 TXE 置位时由硬件置 1" />。等标志的活它也外包给了 `UART_WaitOnFlagUntilTimeout`，咱们把这个函数的骨架抽出来：

```c
  while ((__HAL_UART_GET_FLAG(huart, Flag) ? SET : RESET) == Status)
  {
    /* Check for the Timeout */
    if (Timeout != HAL_MAX_DELAY)
    {
      if (((HAL_GetTick() - Tickstart) > Timeout) || (Timeout == 0U))
      {

        return HAL_TIMEOUT;
      }

      if ((READ_BIT(huart->Instance->CR1, USART_CR1_RE) != 0U) && (Flag != UART_FLAG_TXE) && (Flag != UART_FLAG_TC))
      {
        if (__HAL_UART_GET_FLAG(huart, UART_FLAG_ORE) == SET)
        {
          /* Clear Overrun Error flag*/
          __HAL_UART_CLEAR_OREFLAG(huart);
          ...
          return HAL_ERROR;
        }
      }
    }
  }
  return HAL_OK;
```

咱们读出来的差别有两层。外面那层记的是时间，咱们每传一个字节，它都替咱们查一遍超时，`HAL_GetTick()` 回来的毫秒数要是超过了咱们传进去的 Timeout，它就不等了，就直接给咱们返回 HAL_TIMEOUT，咱们传的是 `HAL_MAX_DELAY`（它在 stm32f1xx_hal_def.h 里就是 0xFFFFFFFF，等于把超时给关掉了）<RefLink id="4" preview="stm32f1xx_hal_def.h：HAL_MAX_DELAY 定义为 0xFFFFFFFFU" />。里面那层照顾的是接收，它等着收的时候要是发现 ORE 置位了，就把标志清掉了，把这次的传输作废掉，给咱们返回一个 HAL_ERROR。所以 HAL 版跟寄存器版数的是同一批标志位，一个字节一个字节地轮询这一点上它们没有任何区别，多出来的全是簿记活，超时检查、错误分支、状态机的切换。簿记是买来的保险，代价就是那多出来的三千多字节。

## 轮询为什么简单，又为什么贵

轮询的好处是简单，咱们这页已经看见了，咱们不需要中断向量，NVIC 咱们也用不着（NVIC 是给中断排座次的硬件，座次定的是谁的中断排在前面被响应，这套在[异常与中断那一章](../../04-exceptions/01-exception-model/05-priority)讲过了），缓冲区咱们也不需要，一个 while 循环加两个标志位就是它的全部。那轮询又贵在什么地方，咱们算给您看，一个 8N1 的帧（8 个数据位、无校验位、1 个停止位，就是上一页算过的那套配置）是十个位，115200 波特下每一帧占线 86.8 微秒的时间，咱们模板的 CPU 是 64 MHz，这笔换算咱们写了个小程序放在 `.dsh/rewrite/scratch/03-polling-echo/` 里：

```bash
python3 .dsh/rewrite/scratch/03-polling-echo/echo_cost.py
```

```output
baud=115200: 帧时间=86.8us, 64MHz 下空转周期数=5556
baud=9600: 帧时间=1041.7us, 64MHz 下空转周期数=66667
```

咱们每收一个字节，CPU 就得在 while 里原地待上五千多个周期，9600 波特下更是六万六千个周期了，这段时间它哪也去不了。那这个循环跟丢不丢字是什么关系，咱们把 getc 和 putc 的等待时序并排对一下看，两者的等待是错开走的，CPU 在等下一个字节到位的时候，上一个字节正在线上一位一位地爬，收发的等待互相重叠，所以这个循环在纯回显的活里跟得上线速。真正的代价是它把 CPU 的时间整个绑在了串口节拍上，您想在回显之外干任何别的事，都得从每字节五千多个周期的预算里抠，抠超了取件就来不及，上一页讲过 RDR 里压着旧字节时新帧再到的下场，ORE 就置位了，移位寄存器里的新帧就丢了。咱们要解开这个绑，就得换一个办法：字节到了的时候，硬件会来叫咱们，CPU 数着问的路子就到此为止，这就是下一页[接收中断与环形缓冲](./04-receive-interrupt)要办的事。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，加一块 USB 转串口的小板，接线法咱们在上一页写过）。
要观察什么：咱们把 HAL 版固件烧进去，烧好之后用串口助手以 115200 发一串字节给咱们，然后在发送的同时让 CPU 顺带干点别的活（比如翻转 LED），看看咱们的回显还全不全。
预期现象：纯回显的时候，咱们收到的字节跟发出去的一个不差，串着干别活的时候要是取件慢过了 86.8 微秒（一个字节的预算，就是上面算出来的那笔），就该看到丢字或者 ORE 置位了。
手册依据：RM0008 的 27.6.1 节写了 RXNE 与 ORE 的置位条件，ORE 是取件不及时时新帧被丢弃的地方。
记录：待填的模板，咱们还没有在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3"
    quotes="Bits 2:0 LATENCY: Latency || 0 wait states, if 0 < SYSCLK ≤ 24 MHz || 1 wait state, if 24 MHz < SYSCLK ≤ 48 MHz || 2 wait states, if 48 MHz < SYSCLK ≤ 72 MHz"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="8.3.2"
    quotes="1110: PLL input clock x 16 || 100: HCLK divided by 2"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.1"
    quotes="Bit 6 TC: Transmission complete. This bit is set by hardware if the transmission of a frame containing data is complete and if TXE is set."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_def.h / stm32f1xx_hal_uart.c"
    publisher="ST"
    year="2016"
    chapter="HAL_MAX_DELAY / HAL_UART_Transmit / HAL_UART_Receive / UART_WaitOnFlagUntilTimeout"
    quotes="#define HAL_MAX_DELAY      0xFFFFFFFFU || if (UART_WaitOnFlagUntilTimeout(huart, UART_FLAG_TXE, RESET, tickstart, Timeout) != HAL_OK) ... return HAL_TIMEOUT; || huart->Instance->DR = (uint8_t)(*pdata8bits & 0xFFU);"
  />
</ReferenceCard>
