---
title: 读一颗串行 Flash 的 JEDEC ID
description: 用 SPI 的全双工交换把串行 Flash 的身份码读回来时，总线上过的是哪四个字节，以及 F103 的 SPI1 照手册流程写寄存器的完整走法。
chapter: 8
order: 2
tags:
  - blue-pill
  - spi
difficulty: intermediate
---

# 读一颗串行 Flash 的 JEDEC ID

这一章是选读的内容，您要是赶主线，从[章导览](./)直接跳过去也不影响后面的章节。上一页咱们把四根线、片选和四种模式都认全了，这一页是本章的最后一页，咱们要做一件完整的活，照主模式全双工的流程，把一颗串行 Flash 的 JEDEC ID 读回来给您看。JEDEC ID 指的是器件的身份码，它的长度是三个字节，咱们按公开的通用做法把它解读成制造商、存储类型、容量各占一个字节（这个分法咱们没查到标准出处，它的边界咱们放在下面一段交代）。字节序列咱们在电脑上真摆了一遍，寄存器的写法咱们也写成了 C 代码并且编译过了，咱们都贴在下面。

有一个前提笔者得交代在前面。咱们手里有 ST 的手册，可是手头这颗串行 Flash 的器件手册不在，读身份码的命令和回应的字节含义，咱们只能按公开的通用做法写，并且把假设给您标清楚。所以这一页给出的是命令字节怎么发、回应怎么收的通用骨架，三个回应字节的解读您得拿您那颗器件自己的数据手册来对，咱们不给任何具体型号下判断。

## 总线上过的是哪四个字节

SPI 没有 I2C 那样的器件地址和寄存器号，主机一上来发的第一个字节就是命令本身。按公开的通用做法，读 JEDEC ID 的命令字节是 0x9F，从机收到了它之后，接着的三个字节交换里把身份码一个一个送回来。咱们上一页讲过收发同拍这件事，这里就能亲手摸到它了，主机想收字节的话，咱们也得同时往线上放一个字节，放的这个字节平常叫哑字节，填什么一般不讲究，咱们用 0xFF。

头一组交换还有个细节咱们得停下来看一眼。主机发 0x9F 的八个拍里，从机还没进入应答的状态，MISO 线上空着的，所以主机换回来的字节是无效的，咱们把它扔掉就好。身份码咱们从第二组交换开始数。

字节序列咱们用 Python 摆了一遍，程序放在了 `.dsh/rewrite/scratch/02-read-a-jedec-id/jedec_frames.py` 里，您想复跑就敲一遍：

```bash
python3 .dsh/rewrite/scratch/02-read-a-jedec-id/jedec_frames.py
```

```output
JEDEC ID 读操作，模式 0，逐字节交换：
  交换序号   主机发(MOSI)        从机回(MISO)
  第 1 组     0x9F [ 1 0 0 1 1 1 1 1 ]   0x00 [ 0 0 0 0 0 0 0 0 ]
  第 2 组     0xFF [ 1 1 1 1 1 1 1 1 ]   0xEF [ 1 1 1 0 1 1 1 1 ]
  第 3 组     0xFF [ 1 1 1 1 1 1 1 1 ]   0x40 [ 0 1 0 0 0 0 0 0 ]
  第 4 组     0xFF [ 1 1 1 1 1 1 1 1 ]   0x17 [ 0 0 0 1 0 1 1 1 ]

主机收到的身份字节：0xEF 0x40 0x17
  第 1 字节当制造商 ID，第 2 字节当存储类型，第 3 字节当容量
  （三个值是假设值，不是任何具体型号的实测）
```

这个输出咱们得念清楚边界。移位寄存器的互换是按上一页讲的两边接成环的模型逐位模拟的，从机回应的三个字节 0xEF、0x40、0x17 是咱们随手挑的假设值，命令 0x9F 和三个回应字节的解读办法都是公开的通用做法，这两样咱们都没有器件手册撑着，您拿它们当演示就好，别当成某颗器件的实测。真到板上读的时候，换回来的三个字节是什么，咱们留了实验槽位在后面。

```mermaid
flowchart LR
    CS["片选拉低，选中从机"] --> B1["第 1 组：发 0x9F，换回无效字节"]
    B1 --> B2["第 2 组：发哑字节，换回制造商 ID"]
    B2 --> B3["第 3 组：发哑字节，换回存储类型"]
    B3 --> B4["第 4 组：发哑字节，换回容量"]
    B4 --> CS1["等最后一拍走完，片选拉高"]
```

## 落到 F103 的 SPI1 上

字节序列定了，剩下的问题是怎么让 SPI1 照着把它送出去。咱们分三步走，引脚的安顿、SPI1 的配置、收发的循环，每一步都有手册的原文撑着。

### 引脚的安顿

咱们用 SPI1，它的四个脚落在 PA4 到 PA7 上。咱们照着数据手册的引脚定义表给它们各归各位，PA4 给了片选（复用源是 SPI1_NSS），PA5 给了 SCK（SPI1_SCK），PA6 给了 MISO（SPI1_MISO），PA7 给了 MOSI（SPI1_MOSI）<RefLink id="1" preview="DS5319 Rev 20, 表 5 引脚定义：PA4 到 PA7 的 SPI1 复用" />。上一页咱们说过，要靠片选拉低来划帧的话，NSS 就得由咱们拿普通 GPIO 来管。所以咱们把四个脚安顿成了这样，PA4 配成了普通推挽输出，咱们拿它当片选。PA5 和 PA7 的输出由外设驱动，咱们给它们配了复用推挽。PA6 是外设的输入，咱们给它配浮空输入就行。复用推挽对应的组合是 CNF=10，浮空输入对应的是 CNF=01 加 MODE=00，这些组合在 RM0008 的 GPIO 配置表里都能对上<RefLink id="2" preview="RM0008 Rev 21, 9.2 表 20/21：CNF 与 MODE 的组合" />。开时钟别漏了，SPI1 挂的是 APB2，GPIOA 也是 APB2 上的，CMSIS 头文件里 `RCC_APB2ENR_SPI1EN` 的注释写着 SPI 1 clock enable，出处是第三方的 STM32CubeF1 仓库里 stm32f103xb.h 的第 1306 行。

### SPI1 怎么配

RM0008 的 25.3.3 节给了主模式的配置流程，咱们照着逐条落<RefLink id="3" preview="RM0008 Rev 21, 25.3.3：主模式配置流程六条" />。波特率咱们拿 BR[2:0] 来选，它的工作是把 PCLK 分频成 SCK，咱们选了 111 档，选中的是 fPCLK/256<RefLink id="4" preview="RM0008 Rev 21, 25.5.1 BR[2:0]：000 是 fPCLK/2，111 是 fPCLK/256" />，APB2 跑 64 MHz 的时候 SCK 是 250 kHz，对咱们这个演示来说够慢也够稳。模式咱们选了 0，配的是 CPOL=0 加 CPHA=0，串行 Flash 按公开资料常用的也是模式 0，不过这个说法咱们同样没有器件手册撑着，您那颗器件要是不一样，咱们把 CPOL 和 CPHA 两位改一下就行。帧长咱们拿 DFF 位选成 8 位，手册提醒过它要在 SPI 关着的时候写<RefLink id="5" preview="RM0008 Rev 21, 25.5.1 DFF 注：SPE=0 时才能写" />。位序默认的是 MSB 在前，咱们不用去动 LSBFIRST。NSS 咱们走软件管理，SSM 和 SSI 都由咱们置起来，外设的 NSS 脚就不管事了，片选由咱们自己拿 PA4 来拉<RefLink id="3" />。MSTR 咱们置成主机，最后的 SPE 置 1 使能，流程的末一条写的就是 MSTR 和 SPE 必须置起来<RefLink id="3" />。

### 收发循环照手册的流程走

全双工的逐字节流程，RM0008 的 25.3.5 节写成了五步<RefLink id="6" preview="RM0008 Rev 21, 25.3.5：全双工主模式收发五步" />。使能之后咱们写第一个字节进数据寄存器，然后咱们等 TXE 置起再写下一个，等 RXNE 置起了就读回一个，咱们就这样一轮一轮换，最后一组咱们收完之后，咱们等 TXE 再等 BSY 清零，咱们才能关外设。手册还专门提醒了咱们，写发送缓冲之前咱们必须确认 TXE 已经置起，不然会盖掉上一个还没送出去的字节<RefLink id="7" preview="RM0008 Rev 21, 25.3.5 注：写 Tx buffer 前必须 TXE=1" />。清 TXE 靠的是写数据寄存器，清 RXNE 靠的是读数据寄存器，都是硬件自动办的，咱们不用手清<RefLink id="8" preview="RM0008 Rev 21, 25.3.5：TXE 写 DR 清，RXNE 读 DR 清" />。

咱们把这些落成了 C 代码，整份的文件放在了 `.dsh/rewrite/scratch/02-read-a-jedec-id/jedec-template/main.c` 里，放进文档之前笔者已经编译过了：

```c
#include "stm32f103xb.h"

/* 只证明能编译，没在开发板上跑过。JEDEC ID 命令 0x9F 与回应的三个字节
 * 按公开通用做法假设，不代表任何具体型号。 */

#define SPI_TIMEOUT 10000U

/* 命令字节和三个哑字节。哑字节填什么通常不讲究，这里用 0xFF。 */
static const uint8_t jedec_frame[4] = {0x9FU, 0xFFU, 0xFFU, 0xFFU};

static int wait_set(volatile uint32_t *reg, uint32_t mask) {
  for (unsigned i = 0; i < SPI_TIMEOUT; ++i) {
    if ((*reg & mask) != 0U) { return 0; }
  }
  return -1;   /* 超时 */
}

static void spi1_pins_and_clock(void) {
  RCC->APB2ENR |= RCC_APB2ENR_IOPAEN;   /* GPIOA 开时钟 */
  RCC->APB2ENR |= RCC_APB2ENR_SPI1EN;   /* SPI1 挂在 APB2 上，开时钟 */
  /* PA4=片选，普通推挽输出，CNF=00 MODE=01；
   * PA5=SCK、PA7=MOSI，复用推挽输出，CNF=10 MODE=11；
   * PA6=MISO，浮空输入，CNF=01 MODE=00。拼进 CRL 的高 16 位。 */
  GPIOA->CRL = (GPIOA->CRL & 0x0000FFFFU) | 0xB4B10000U;
  GPIOA->BSRR = GPIO_BSRR_BS4;          /* 片选先停在高位，不选中任何人 */
  /* 模式 0（CPOL=0 CPHA=0），8 位帧，MSB 在前，
   * BR=111 选 fPCLK/256，64 MHz 下 SCK 是 250 kHz，
   * 软件管片选，SSM=1 且 SSI=1，主机模式，末尾置 SPE 使能。 */
  SPI1->CR1 = SPI_CR1_SSM | SPI_CR1_SSI | SPI_CR1_MSTR | SPI_CR1_BR |
              SPI_CR1_SPE;
}

/* 发 frame 里的四个字节，把交换回来的后三个字节收进 out。 */
static int spi_read_jedec_id(uint8_t out[3]) {
  GPIOA->BSRR = GPIO_BSRR_BR4;          /* 片选拉低，选中从机 */
  for (unsigned i = 0; i < 4U; ++i) {
    if (wait_set(&SPI1->SR, SPI_SR_TXE) != 0) { GPIOA->BSRR = GPIO_BSRR_BS4; return -1; }
    SPI1->DR = jedec_frame[i];   /* 8 位帧，寄存器照 16 位写 */
    if (wait_set(&SPI1->SR, SPI_SR_RXNE) != 0) { GPIOA->BSRR = GPIO_BSRR_BS4; return -2; }
    uint8_t got = (uint8_t)SPI1->DR;   /* 取低 8 位就够了 */
    if (i > 0U) { out[i - 1U] = got; }  /* 第一组换回来的是无效字节，丢掉 */
  }
  if (wait_set(&SPI1->SR, SPI_SR_TXE) != 0) { GPIOA->BSRR = GPIO_BSRR_BS4; return -3; }
  while ((SPI1->SR & SPI_SR_BSY) != 0U) { }   /* 等最后一拍走完再松片选 */
  GPIOA->BSRR = GPIO_BSRR_BS4;          /* 片选拉高，一帧结束 */
  return 0;
}

int main(void) {
  spi1_pins_and_clock();
  uint8_t id[3] = {0U, 0U, 0U};
  (void)spi_read_jedec_id(id);
  (void)id;
  while (1) { }
}
```

配置函数和收发函数里几个写法咱们交代一下来龙去脉。片选一开始咱们把它停在高位，靠的是写 BSRR 置位和复位，因为 RM0008 说了这个寄存器能一次改一位、读写之间不怕中断插进来<RefLink id="9" preview="RM0008 Rev 21, 9.1.2：BSRR 原子置位复位" />。收发循环和手册五步的对应关系是，每组交换咱们等 TXE 置起之后再写字节，然后咱们等 RXNE 置起读回来，最后一组读完之后咱们补一次等 TXE 加等 BSY 清零，这跟 25.3.8 节关外设前的等待次序是同一条<RefLink id="10" preview="RM0008 Rev 21, 25.3.8：RXNE、TXE、BSY=0 之后才关 SPE" />，咱们虽然这一趟不关外设，但是最后一拍没走完就松片选的话，从机可能还差了半位没送完，等 BSY 是为了把整帧划利索。等待循环里放了超时计数，卡住了就返回负数报出卡在哪一步，这个写法跟[一次寄存器读写](../05-i2c/02-register-write-read)那页的轮询是同一个路子。

编译的命令和输出咱们都贴在这儿，构建的目录没放进模板目录里：

```bash
cmake -S .dsh/rewrite/scratch/02-read-a-jedec-id/jedec-template \
      -B .dsh/rewrite/scratch/02-read-a-jedec-id/jedec-build \
      -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build .dsh/rewrite/scratch/02-read-a-jedec-id/jedec-build -j4
```

```output
[100%] Linking C executable STM32F1.elf
Generating STM32F1.bin
   text	   data	    bss	    dec	    hex	filename
    656	      1	      4	    661	    295	/home/charliechen/ST-forge/.dsh/rewrite/scratch/02-read-a-jedec-id/jedec-build/STM32F1.elf
[100%] Built target STM32F1.elf
```

::: warning
片选要罩住整个命令加回应的区间，中间咱们不能松。0x9F 发完就拉高片选的话，从机就把这一帧当废弃了，后面换回来的字节没有意义。另外每一帧之间的界限也得分明，上一页引过的手册注释说了，需要在传输之间取消选中的从机，得由咱们拿 GPIO 在软件里拉片选<RefLink id="3" />，咱们这段代码就是这么干的。
:::

## 往下走

本章到这里就收尾了。下一章咱们回到芯片内部，讲片上的 Flash 怎么擦怎么写，要对付的对象是咱们自己的程序代码住着的存储。

## 本章自检

读完了本章，您可以拿这几个问题验一验自己，答不上来的话回对应页再看一遍：

- SPI 的四根线各干什么活，MOSI 和 MISO 的方向在主机这头是进还是出？（见[四根线与四种模式](./01-four-wires-and-modes)）
- 时钟极性和相位两个位怎样组合出四种模式，换模式之前为什么得关掉了 SPI 才能改？
- 主机想从从机收一个字节，为什么也得往线上发一个字节？
- 读 JEDEC ID 的四组交换里，主机换回来的第一组为什么要扔掉？
- TXE 和 RXNE 各表示什么，各靠什么动作清掉，最后一组交换收完为什么还要等 BSY 清零？

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，咱们外接一颗串行 Flash，用调试器看内存里收到的字节数组）。
要观察什么：咱们把 `spi_read_jedec_id` 收回来的三个字节从 `id` 数组里读出来看。
预期现象：咱们应当看到三个非零的字节，头一个的值像制造商编号，可是具体是什么值得器件手册来对，咱们按公开做法写的假设值在这儿不作数。
手册依据：命令和回应的解读是公开的通用做法，咱们没找到器件手册，字节含义得您手头那颗器件的数据手册说了算。
记录：待填的模板，咱们还没在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/xB datasheet"
    publisher="ST"
    year="2024"
    chapter="表 5 引脚定义"
    quotes="PA4: SPI1_NSS/USART2_CK/ADC12_IN4 || PA5: SPI1_SCK/ADC12_IN5 || PA6: SPI1_MISO/ADC12_IN6/TIM3_CH1 || PA7: SPI1_MOSI/ADC12_IN7/TIM3_CH2"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="9.2 表 20、表 21"
    quotes="Alternate Function output Push-pull: CNF=10 || Input floating: CNF=01, MODE=00"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.3"
    quotes="In NSS software mode, set the SSM and SSI bits in the SPI_CR1 register. || The MSTR and SPE bits must be set. || When a master is communicating with SPI slaves which need to be de-selected between transmissions, the NSS pin must be configured as GPIO or another GPIO must be used and toggled by software."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.5.1"
    quotes="Bits 5:3 BR[2:0]: Baud rate control. 000: fPCLK/2 ... 111: fPCLK/256."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.5.1"
    quotes="DFF: Data frame format. 0: 8-bit data frame format. Note: This bit should be written only when SPI is disabled (SPE = '0') for correct operation."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.5"
    quotes="Enable the SPI by setting the SPE bit to 1. || Write the first data item to be transmitted into the SPI_DR register (this clears the TXE flag). || Wait until TXE=1 and write the second data item ... wait until RXNE=1 and read the SPI_DR ... || Wait until TXE=1 and then wait until BSY=0 before disabling the SPI."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.5"
    quotes="The software must ensure that the TXE flag is set to 1 before attempting to write to the Tx buffer. Otherwise, it overwrites the data previously written to the Tx buffer."
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.5"
    quotes="Clearing the TXE bit is performed by writing to the SPI_DR register. || Clearing the RXNE bit is performed by reading the SPI_DR register."
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="9.1.2"
    quotes="This is achieved by programming to '1' the Bit Set/Reset register (GPIOx_BSRR, or for reset only GPIOx_BRR) to select the bits to modify."
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2023"
    chapter="25.3.8"
    quotes="Wait until RXNE=1 to receive the last data || Wait until TXE=1 || Then wait until BSY=0 || Disable the SPI (SPE=0)"
  />
</ReferenceCard>
